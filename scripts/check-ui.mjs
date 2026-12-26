/* global window, document */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker, workerData, isMainThread } from "node:worker_threads";
import {
  DIST_DEMO_DIR, LOCALES, VIEWPORTS, discoverReachableRoutes,
  launchBrowser, loadLocaleCopy, startStaticServer,
} from "./ui-checks/browser.mjs";
import { checkGuideDestinations, checkSharedControls } from "./ui-checks/controls.mjs";
import {
  checkConnectionsFlow, checkDevicesFlow, checkDnsLivePolling, checkDnsLogsFlow,
  checkMemoryFlow, checkMetricAvailability, checkTrafficAttributionFlow,
} from "./ui-checks/insights.mjs";
import { inspectPageInvariants } from "./ui-checks/invariants.mjs";
import {
  checkFlowWorkbench, checkNetworkFlows, checkPolicyWorkbenchScale, checkTopologyWorkbench,
} from "./ui-checks/network.mjs";
import { checkContainersFlow, checkLiveRouterTerminal, checkServicesFlow } from "./ui-checks/services.mjs";
import { checkColdWorkspaceNavigation, checkSidebarFlow } from "./ui-checks/sidebar.mjs";
import {
  checkBackupFlow, checkCompatibility, checkConfigWrites, checkLoginFlow, checkMaintenancePage,
  checkPasswordFlow, checkSystemPagesFlow,
} from "./ui-checks/system.mjs";

const failDir = path.join(os.tmpdir(), "vista-check-ui-failures");

function resolveConcurrency() {
  const requested = Number(process.env.VISTA_UI_CONCURRENCY);
  if (Number.isSafeInteger(requested) && requested > 0) return requested;
  return Math.min(16, Math.max(2, Math.floor(os.availableParallelism() * 2 / 3)));
}

async function runPool(tasks, concurrency, cursor) {
  const errors = [];
  async function worker() {
    for (;;) {
      const task = tasks[Atomics.add(cursor, 0, 1)];
      if (!task) return;
      const { name, run } = task;
      const start = performance.now();
      try {
        await run();
      } catch (cause) {
        errors.push(new Error(name, { cause }));
      } finally {
        if (process.env.VISTA_UI_PROFILE === "1") console.log(`${name}: ${Math.round(performance.now() - start)}ms`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  if (errors.length) throw new AggregateError(errors, `${errors.length} UI tasks failed`);
}

async function withPage(browser, viewport, locale, run, layout) {
  // Keep normal motion and glass for layout and captures. Functional tests
  // use the app's reduced effects to avoid repainting blurred overlays.
  const fullRender = layout || process.env.VISTA_UI_SCREENSHOTS;
  const page = await browser.newPage({
    viewport: { width: viewport.width, height: viewport.height },
  });
  try {
    if (!fullRender) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setEmulatedMedia", { features: [
        { name: "prefers-reduced-motion", value: "reduce" },
        { name: "prefers-reduced-transparency", value: "reduce" },
      ] });
    }
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.addInitScript((lng) => {
      window.localStorage.setItem("landscape_vista_locale", lng);
      window.localStorage.setItem("landscape_vista_mock_scenario", "power");
    }, locale);
    await run(page, pageErrors);
    assert.deepEqual(pageErrors, []);
  } finally {
    await page.close();
  }
}

// Hash navigation can leave the previous route's main visible while the next
// chunk loads. Wait for real data on each workbench before measuring it.
const ready = {
  "/": '[data-guide="cores"]',
  "/login": 'form input[autocomplete="current-password"]',
  "/devices": '[data-slot="devices-workbench"] [data-row-id]',
  "/network/topology": '[data-slot="logical-topology-canvas"]',
  "/network/flows": '[data-slot="flows-workbench"] [data-ledger-row]',
  "/network/dns": '[data-slot="dns-rule-step"]',
  "/network/geo": '[data-slot="geo-source-card"]',
  "/network/security": '[data-slot="security-workbench"] [data-ledger-row]',
  "/services/containers": '[data-slot="docker-ledger-row"]',
  "/services/domains": '[data-slot="domains-workbench"] [data-ledger-row]',
  "/services/gateway": '[data-slot="proxy-rule-row"]',
  "/insights/traffic": '[data-slot="traffic-attribution-table"] [data-slot="ledger-frame"]',
  "/insights/connections": '[data-slot="connections-live-view"] [data-slot="load-more-bar"]',
  "/insights/dns": '[data-slot="dns-logs-table"] [data-row-id]',
};

async function checkLayout(page, pageErrors, baseUrl, routes, viewport, locale, failures) {
  const main = page.locator("main");
  for (const route of routes) {
    await page.goto(`${baseUrl}/#${route}`);
    if (ready[route]) {
      await page.waitForFunction((selector) => document.querySelector(selector)?.checkVisibility(), ready[route]);
    }
    await main.waitFor();
    await checkMaintenancePage(page, route, viewport, locale);
    const issues = await inspectPageInvariants(page, viewport);
    issues.push(...pageErrors.splice(0).map((message) => `Uncaught page error: ${message}`));
    if (!(await main.innerText()).trim()) issues.push("Main content rendered empty.");
    if (issues.length) {
      fs.mkdirSync(failDir, { recursive: true });
      const slug = route === "/" ? "overview" : route.slice(1).replace(/\//g, "-");
      const shotPath = path.join(failDir, `${viewport.name}_${locale}_${slug}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      failures.push(`  [${viewport.name} · ${locale}] ${route} (screenshot: ${shotPath})\n    ${issues.join("\n    ")}`);
    }
  }
}

function createTasks(browser, baseUrl, routes, failures) {
  const tasks = [
    { name: "shared-controls", run: () => checkSharedControls(browser) },
    { name: "dns-live-polling", run: () => checkDnsLivePolling(browser, baseUrl) },
    { name: "live-router-terminal", run: () => checkLiveRouterTerminal(browser) },
  ];
  const locales = LOCALES.map((locale) => ({ locale, copy: loadLocaleCopy(locale) }));
  const surfaces = VIEWPORTS.flatMap((viewport) => locales.map(({ locale, copy }) => ({ viewport, locale, copy })));
  function schedule(name, check, include = () => true) {
    for (const surface of surfaces.filter(include)) {
      const { viewport, locale } = surface;
      tasks.push({
        name: `${name} · ${viewport.name} · ${locale}`,
        run: () => withPage(browser, viewport, locale, (page, errors) => check(page, surface, errors), name === "layout"),
      });
    }
  }

  // Queue long flows first. Each task owns its context, storage and mock state.
  const compact = ({ viewport }) => viewport.width <= 1366;
  const perLocale = ({ viewport }) => viewport.width === 1366;
  schedule("policy-scale", (page, { viewport, copy }) =>
    checkPolicyWorkbenchScale(page, baseUrl, viewport, copy, { editors: true }), ({ viewport }) => viewport.width === 1920);
  schedule("cold-navigation", (page, { copy }) => checkColdWorkspaceNavigation(page, baseUrl, copy), perLocale);
  schedule("devices", (page, { viewport, copy }) => checkDevicesFlow(page, baseUrl, viewport, copy));
  schedule("system", (page, { viewport, copy }) => checkSystemPagesFlow(page, baseUrl, viewport, copy));
  schedule("layout", (page, { viewport, locale }, errors) =>
    checkLayout(page, errors, baseUrl, routes, viewport, locale, failures));
  schedule("config-writes", (page) => checkConfigWrites(page, baseUrl), perLocale);
  schedule("guides", (page) => checkGuideDestinations(page, baseUrl),
    ({ viewport }) => viewport.width === 390 || viewport.width === 1366);
  schedule("network", (page, { viewport, copy }) => checkNetworkFlows(page, baseUrl, viewport, copy), compact);
  schedule("dns-logs", (page, { viewport, copy }) => checkDnsLogsFlow(page, baseUrl, viewport, copy));
  schedule("connections", (page, { viewport, copy }) => checkConnectionsFlow(page, baseUrl, viewport, copy));
  schedule("flows", (page, { viewport, copy }) => checkFlowWorkbench(page, baseUrl, viewport, copy));
  schedule("compatibility", (page, { viewport }) => checkCompatibility(page, baseUrl, viewport));
  schedule("traffic", (page, { viewport, copy }) => checkTrafficAttributionFlow(page, baseUrl, viewport, copy));
  schedule("metric-availability", (page) => checkMetricAvailability(page, baseUrl), perLocale);
  schedule("containers", (page, { viewport, locale, copy }) => checkContainersFlow(page, baseUrl, viewport, locale, copy),
    (surface) => compact(surface) || (surface.viewport.width === 1920 && surface.locale === "en-US"));
  schedule("services", (page, { viewport, locale, copy }) => checkServicesFlow(page, baseUrl, viewport, locale, copy), compact);
  schedule("topology", (page, { viewport, copy }) => checkTopologyWorkbench(page, baseUrl, viewport, copy));
  schedule("sidebar", (page, { viewport, locale, copy }) => checkSidebarFlow(page, baseUrl, viewport, locale, copy));
  // Exercise each login entry point (mobile menu, rail, expanded sidebar).
  schedule("login", (page, { viewport, locale }) =>
    checkLoginFlow(page, baseUrl, viewport.width, viewport.width === 390 && locale === "zh-CN"), compact);
  schedule("password", (page, { copy }) => checkPasswordFlow(page, baseUrl, copy), perLocale);
  schedule("memory", (page, { copy }) => checkMemoryFlow(page, baseUrl, copy), perLocale);
  schedule("backup", (page, { viewport, locale, copy }) => checkBackupFlow(page, baseUrl, viewport, locale, copy));
  return tasks;
}

async function runBrowser({ concurrency, cursor, routes }) {
  const { server, baseUrl } = await startStaticServer(DIST_DEMO_DIR);
  const failures = [];
  let browser;
  try {
    browser = await launchBrowser();
    await runPool(createTasks(browser, baseUrl, routes, failures), concurrency, cursor);
  } finally {
    if (failures.length) {
      console.error(`UI check failed (${failures.length} route/surface violations):\n${failures.join("\n")}`);
    }
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
  if (failures.length) throw new Error("Layout violations");
}

async function main() {
  if (!isMainThread) return runBrowser(workerData);
  if (!fs.existsSync(DIST_DEMO_DIR)) {
    throw new Error("dist/demo/ does not exist. Run `pnpm build:demo` before `pnpm check:ui`.");
  }
  const routes = discoverReachableRoutes();
  assert.ok(routes.includes("/login"), "Missing /login in the route registry");
  const concurrency = resolveConcurrency();
  // Each browser builds the same ordered list. Claim each task exactly once,
  // without pinning a slow surface to a particular browser or Node event loop.
  const cursor = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const browsers = Math.min(4, Math.ceil(concurrency / 8));
  console.log(`Running with ${concurrency} slots in ${browsers} browsers`);
  await Promise.all(Array.from({ length: browsers }, (_, index) => {
    const slots = Math.floor(concurrency / browsers) + Number(index < concurrency % browsers);
    const options = { concurrency: slots, cursor, routes };
    if (index === 0) return runBrowser(options);
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: options });
      worker.once("error", reject);
      worker.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`Browser worker exited with ${code}`)));
    });
  }));
  console.log(`UI check passed (${routes.length} routes x ${VIEWPORTS.length} viewports x ${LOCALES.length} locales = ${routes.length * VIEWPORTS.length * LOCALES.length} checks, plus shared controls, contrast, sidebar, system, insights, network, and services flows).`);
}

main().catch((error) => {
  console.error("UI check crashed:", error);
  process.exitCode = 1;
});
