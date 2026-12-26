/* global window */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DIST_DEMO_DIR, LOCALES, VIEWPORTS, discoverReachableRoutes,
  launchBrowser, loadLocaleCopy, startStaticServer,
} from "./ui-checks/browser.mjs";
import { checkSharedControls } from "./ui-checks/controls.mjs";
import { checkDevicesFlow, checkDnsLivePolling, checkInsightsFlows, checkMemoryFlow, checkTrafficAttributionFlow } from "./ui-checks/insights.mjs";
import { inspectPageInvariants } from "./ui-checks/invariants.mjs";
import { checkNetworkFlows, checkWave3Network } from "./ui-checks/network.mjs";
import { checkContainersFlow, checkLiveRouterTerminal, checkServicesFlow } from "./ui-checks/services.mjs";
import { checkSidebarFlow } from "./ui-checks/sidebar.mjs";
import {
  checkBackupFlow, checkCompatibility, checkLoginFlow, checkMaintenancePage,
  checkPasswordFlow, checkSystemPagesFlow,
} from "./ui-checks/system.mjs";

const failDir = path.join(os.tmpdir(), "vista-check-ui-failures");

function resolveConcurrency() {
  const requested = Number.parseInt(process.env.VISTA_UI_CONCURRENCY || "", 10);
  if (Number.isFinite(requested) && requested > 0) return requested;
  const cpuCount = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  return Math.min(6, Math.max(2, Math.floor(cpuCount / 2)));
}

async function runPool(tasks, concurrency) {
  const errors = [];
  let cursor = 0;
  const workerCount = Math.min(concurrency, tasks.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < tasks.length) {
        const current = tasks[cursor++];
        try {
          await current.run();
        } catch (error) {
          errors.push({ name: current.name, error });
        }
      }
    }),
  );
  if (errors.length) {
    const names = errors.map((item) => item.name).join(", ");
    throw new AggregateError(
      errors.map((item) => item.error),
      `Checks crashed on ${names}`,
    );
  }
}

async function checkSurface(browser, baseUrl, routes, viewport, locale, copy, failures) {
  console.log(`Checking ${viewport.name} · ${locale}`);
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
  });
  try {
    await context.addInitScript((lng) => {
      window.localStorage.setItem("landscape_vista_locale", lng);
      window.localStorage.setItem("landscape_vista_mock_scenario", "power");
    }, locale);
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    for (const route of routes) {
      pageErrors.length = 0;
      await page.goto(`${baseUrl}/#${route}`, { waitUntil: "networkidle" });
      const main = page.locator("main");
      await main.waitFor();
      if (route === "/") {
        await page.locator('[data-guide="cores"]').waitFor({ timeout: 5000 });
      } else if (route === "/login") {
        await page.locator('form input[autocomplete="current-password"]').waitFor({ timeout: 5000 });
      }
      await page.waitForTimeout(120);
      await checkMaintenancePage(page, route, viewport, locale);

      const issues = await inspectPageInvariants(page, viewport);
      issues.push(...pageErrors.map((message) => `Uncaught page error: ${message}`));
      if (!(await main.innerText()).trim()) issues.push("Main content rendered empty.");
      if (issues.length) {
        fs.mkdirSync(failDir, { recursive: true });
        const slug = route === "/" ? "overview" : route.slice(1).replace(/\//g, "-");
        const shotPath = path.join(failDir, `${viewport.name}_${locale}_${slug}.png`);
        await page.screenshot({ path: shotPath, fullPage: true });
        failures.push(`  [${viewport.name} · ${locale}] ${route} (screenshot: ${shotPath})\n    ${issues.join("\n    ")}`);
      }
    }

    pageErrors.length = 0;
    await checkSidebarFlow(page, baseUrl, viewport, locale, copy);
    await checkBackupFlow(page, baseUrl, viewport, locale, copy);
    await checkPasswordFlow(page, baseUrl, copy);
    await checkSystemPagesFlow(page, baseUrl, viewport, copy);
    await checkTrafficAttributionFlow(page, baseUrl, viewport, copy);
    await checkDevicesFlow(page, baseUrl, viewport, copy);
    await checkInsightsFlows(page, baseUrl, viewport, copy);
    await checkMemoryFlow(page, baseUrl, copy);
    if ([390, 1024, 1366].includes(viewport.width)) {
      await checkNetworkFlows(page, baseUrl, viewport, copy);
      await checkServicesFlow(page, baseUrl, viewport, locale, copy);
    }
    await checkWave3Network(page, baseUrl, viewport, copy);
    if (viewport.width === 1920 && locale === "en-US") {
      await checkContainersFlow(page, baseUrl, viewport, locale, copy);
    }
    await checkCompatibility(page, baseUrl, viewport);
    await checkLoginFlow(page, baseUrl, viewport.width, viewport.width === 390 && locale === "zh-CN");
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
}

async function main() {
  if (!fs.existsSync(DIST_DEMO_DIR)) {
    throw new Error("dist/demo/ does not exist. Run `pnpm build:demo` before `pnpm check:ui`.");
  }

  const routes = discoverReachableRoutes();
  assert.ok(routes.includes("/login"), "Missing /login in the route registry");
  const { server, baseUrl } = await startStaticServer(DIST_DEMO_DIR);
  const failures = [];
  let browser;
  try {
    browser = await launchBrowser();
    const copies = LOCALES.map((locale) => [locale, loadLocaleCopy(locale)]);
    const tasks = [
      { name: "shared-controls", run: () => checkSharedControls(browser) },
      { name: "dns-live-polling", run: () => checkDnsLivePolling(browser, baseUrl) },
      { name: "live-router-terminal", run: () => checkLiveRouterTerminal(browser) },
      ...VIEWPORTS.flatMap((viewport) =>
        copies.map(([locale, copy]) => ({
          name: `${viewport.name} · ${locale}`,
          run: () => checkSurface(browser, baseUrl, routes, viewport, locale, copy, failures),
        })),
      ),
    ];
    await runPool(tasks, resolveConcurrency());
  } finally {
    if (failures.length) {
      console.error(`UI check failed (${failures.length} route/surface violations):\n${failures.join("\n")}`);
    }
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }

  if (failures.length) {
    process.exitCode = 1;
    return;
  }

  console.log(`UI check passed (${routes.length} routes x ${VIEWPORTS.length} viewports x ${LOCALES.length} locales = ${routes.length * VIEWPORTS.length * LOCALES.length} checks, plus shared controls, contrast, sidebar, system, insights, network, and services flows).`);
}

main().catch((error) => {
  console.error("UI check crashed:", error);
  process.exitCode = 1;
});
