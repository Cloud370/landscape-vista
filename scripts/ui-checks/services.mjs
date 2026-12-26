/* global document, getComputedStyle */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startStaticServer } from "./browser.mjs";

const slot = (name) => `[data-slot="${name}"]`;
const action = (name) => `[data-action="${name}"]`;
const dockSelector = slot("router-terminal-dock");

async function checkRowGutters(rows, viewport) {
  const expected = viewport.width >= 1024 ? 20 : viewport.width >= 640 ? 16 : 12;
  const padding = await rows.evaluateAll((elements) => elements.map((row) => {
    const { paddingLeft, paddingRight } = getComputedStyle(row);
    return [Number.parseFloat(paddingLeft), Number.parseFloat(paddingRight)];
  }));
  assert.ok(padding.length > 0);
  for (const edges of padding) assert.deepEqual(edges, [expected, expected]);
}

async function checkLedgerGeometry(page, viewport, route) {
  const bar = page.locator(slot("workbench-bar"));
  const first = page.locator("[data-ledger-row]").first();
  await first.waitFor();
  if (viewport.width >= 1024) {
    const header = page.locator("[data-ledger-header]").first();
    const [barBox, headerBox, rowBox] = await Promise.all([bar.boundingBox(), header.boundingBox(), first.boundingBox()]);
    const rem = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize));
    assert.ok(headerBox.y >= barBox.y + barBox.height - 1, `${route} controls precede the ledger`);
    assert.ok(headerBox.height >= rem * 2.25, `${route} ledger heading height`);
    assert.equal(Math.round(rowBox.y), Math.round(headerBox.y + headerBox.height), `${route} first row follows the header`);
    assert.ok(rowBox.height >= rem * 3.5, `${route} row height ${rowBox.height}`);
  }
}

export async function checkContainersFlow(page, baseUrl, viewport, locale, copy) {
  const { containers } = copy;
  await page.goto(`${baseUrl}/#/services/containers`);
  const workbench = page.locator(slot("containers-workbench"));
  const row = page.locator(slot("docker-ledger-row")).filter({ hasText: "edge-proxy" });
  await row.waitFor();
  await checkLedgerGeometry(page, viewport, "containers");
  const containerRows = page.locator(".container-ledger-row");
  await checkRowGutters(containerRows, viewport);

  const registered = row.locator(slot("netns-flows-link"));
  assert.equal(await registered.getAttribute("href"), "#/network/flows?exit=edge-proxy");
  await row.locator(action("inspect-docker")).click();
  const drawer = page.locator(slot("drawer"));
  await drawer.waitFor();
  assert.match(await drawer.innerText(), /d0c1a1f489ab31c074a29b8e1100a001/);
  if (viewport.width >= 768) assert.equal(Math.round((await drawer.boundingBox()).width), 380);
  await captureContainers(page, viewport, locale, "inspector");
  await drawer.getByRole("button", { name: containers.ledger.closeInspector }).click();
  await drawer.waitFor({ state: "hidden" });
  await page.waitForFunction((selector) => document.activeElement?.matches(selector), action("inspect-docker"));

  await page.locator(slot("workbench-view-tabs")).getByRole("button").first().focus();
  await page.keyboard.press("/");
  const search = page.locator("#containers-search");
  assert.equal(await search.evaluate((input) => input === document.activeElement), true);
  await search.fill("edge-proxy");
  await page.locator(slot("containers-sibling-hits")).click();
  const native = page.locator(slot("native-ledger-row")).filter({ hasText: "edge-proxy" });
  await native.waitFor();
  assert.equal(await native.locator(slot("netns-flows-link")).count(), 0);
  assert.match(await native.innerText(), new RegExp(containers.ledger.autostartOn));
  await native.getByRole("button", { name: containers.native.actions.logs, exact: true }).click();
  const logs = page.locator(slot("native-logs-viewer"));
  await logs.waitFor();
  await logs.getByRole("switch", { name: containers.native.logsModal.wrapOn }).click();
  await captureContainers(page, viewport, locale, "logs");
  assert.equal(await logs.getByRole("switch").getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape");
  await logs.waitFor({ state: "hidden" });

  if (viewport.width === 1920) await checkNativeArguments(page, native, containers.native);

  await workbench.getByRole("button", { name: containers.tabs.images, exact: true }).click();
  const pullBar = page.locator(slot("containers-pull-bar"));
  assert.equal(await pullBar.count(), 0);
  await page.locator(slot("workbench-view-tabs")).getByRole("button", { name: containers.tabs.images, exact: true }).focus();
  await page.keyboard.press("/");
  assert.equal(await search.evaluate((input) => input === document.activeElement), true);
  await search.fill("metrics-agent");
  await page.locator('[data-ledger="docker-images"]').getByText("registry.example/metrics-agent:0.9", { exact: true }).waitFor();
  assert.equal(await page.locator('[data-ledger="docker-images"] [data-ledger-row]').count(), 1);
  await search.fill("");
  await workbench.getByRole("button", { name: containers.ledger.pull, exact: true }).click();
  await pullBar.waitFor();
  const geometry = await pullBar.evaluate((bar) => {
    const rootFont = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const radios = [...bar.querySelectorAll('[role="radio"]')].map((radio) => {
      const range = document.createRange();
      range.selectNodeContents(radio);
      return { lines: range.getClientRects().length, fits: radio.scrollWidth <= radio.clientWidth };
    });
    const controls = [...bar.querySelectorAll('[data-slot="segmented-control"], [data-slot="input-group"]')];
    return { height: bar.getBoundingClientRect().height, expectedHeight: rootFont * 2.5, radios,
      fieldHeights: controls.map((control) => control.getBoundingClientRect().height) };
  });
  assert.deepEqual(geometry.fieldHeights, [geometry.expectedHeight, geometry.expectedHeight]);
  if (viewport.width >= 1024) assert.equal(geometry.height, geometry.expectedHeight, "Pull controls fit a single field-height row");
  assert.deepEqual(geometry.radios, [{ lines: 1, fits: true }, { lines: 1, fits: true }]);
  await page.locator('[data-ledger="native-images"]').waitFor();
  await checkRowGutters(containerRows, viewport);
  assert.equal(await page.locator('[data-ledger="native-images"]').getByRole("columnheader").count(), 3);
  await workbench.getByRole("button", { name: containers.tabs.networks, exact: true }).click();
  await page.locator('[data-ledger="native-networks"]').getByRole("switch").first().waitFor();
  await checkRowGutters(containerRows, viewport);
  await page.locator(slot("workbench-view-tabs")).getByRole("button", { name: containers.tabs.networks, exact: true }).focus();
  await page.keyboard.press("/");
  assert.equal(await search.evaluate((input) => input === document.activeElement), true);
  await search.fill("br-ldapps");
  await page.locator('[data-ledger="native-networks"]').getByText("br-ldapps", { exact: true }).waitFor();
  assert.equal(await page.locator('[data-ledger="native-networks"] [data-ledger-row]').count(), 1);
  assert.equal(await page.locator('[data-ledger="docker-networks"] [data-ledger-row]').count(), 0);
  await search.fill("");

  let ptyRequests = 0;
  const countPty = (socket) => { if (new URL(socket.url()).pathname === "/api/ws/pty/sessions") ptyRequests++; };
  page.on("websocket", countPty);
  await page.locator(action("toggle-router-terminal")).click();
  const dock = page.locator(dockSelector);
  const canvas = dock.locator(slot("terminal-canvas"));
  const pane = canvas.locator(slot("terminal-pane"));
  await pane.locator(action("connect-host-shell")).waitFor();
  assert.equal(await pane.getAttribute("data-state"), "idle");
  assert.equal(await dock.locator("form, input").count(), 0);
  const dockBox = await dock.boundingBox();
  assert.equal(Math.round(dockBox.height), 300);
  assert.ok(Math.abs(dockBox.y + dockBox.height - viewport.height) <= 1, "Dock reaches the viewport bottom");
  assert.equal(await dock.evaluate((node) => getComputedStyle(node).boxShadow), "none");
  if (viewport.width >= 1400) await checkDesktopCanvas(page, dock, canvas, viewport, locale);

  await canvas.locator(action("connect-host-shell")).focus();
  await page.keyboard.press("/");
  assert.equal(await canvas.locator(action("connect-host-shell")).evaluate((button) => document.activeElement === button), true);
  await page.keyboard.press("Enter");
  await canvas.locator('[data-state="demo"]').waitFor();
  await dock.locator(action("split-terminal")).click();
  await canvas.locator('[data-state="idle"]').waitFor();
  const [first, second] = await canvas.getByRole("group").all();
  const a = await first.boundingBox();
  const b = await second.boundingBox();
  assert.ok(Math.abs(a.y - b.y) <= 1 && Math.abs(a.x + a.width - b.x) <= 2, "Split panes share one canvas");
  assert.equal(await ptyRequests, 0);
  const resize = await dock.getByRole("separator").boundingBox();
  await page.mouse.move(resize.x + resize.width / 2, resize.y + 3);
  await page.mouse.down();
  await page.mouse.move(resize.x + resize.width / 2, resize.y - 21);
  await page.mouse.up();
  assert.equal(Math.round((await dock.boundingBox()).height), 324);
  await dock.locator(action("maximize-terminal")).click();
  assert.ok(Math.abs((await dock.boundingBox()).height - viewport.height * 0.72) < 2);
  await dock.locator(action("maximize-terminal")).click();

  await captureContainers(page, viewport, locale, "terminal");
  await dock.locator(action("close-terminal")).click();
  await dock.waitFor({ state: "hidden" });
  page.off("websocket", countPty);
}

async function checkDesktopCanvas(page, dock, canvas, viewport, locale) {
  const rail = dock.locator(slot("terminal-rail"));
  const test = async (width) => {
    const sidebar = page.locator(`${slot("sidebar")}[data-mode="expanded"]`);
    await sidebar.waitFor();
    assert.equal(Math.round((await sidebar.boundingBox()).width), 236);
    const dockBox = await dock.boundingBox();
    const canvasBox = await canvas.boundingBox();
    const railBox = await rail.boundingBox();
    assert.equal(Math.round(dockBox.width), width - 236);
    if (dockBox.width >= 1340) {
      assert.equal(Math.round(railBox.width), 156);
      assert.ok(Math.abs(railBox.y - canvasBox.y) < 1);
    } else {
      assert.equal(Math.round(railBox.width), Math.round(dockBox.width));
      assert.ok(Math.abs(railBox.y - canvasBox.y - canvasBox.height) < 1);
    }
    const area = canvasBox.width * canvasBox.height / (dockBox.width * dockBox.height) * 100;
    assert.ok(area >= 90, `Terminal canvas at ${width}px occupies only ${area.toFixed(2)}%`);
    console.log(`  Terminal canvas · ${width}px · ${locale} · ${area.toFixed(2)}%`);
  };
  await test(viewport.width);
  if (viewport.width !== 1920) return;
  try {
    for (const width of [1400, 1440]) {
      await page.setViewportSize({ width, height: viewport.height });
      await test(width);
    }
  } finally {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
  }
}

async function checkNativeArguments(page, nativeRow, copy) {
  const argv = ["echo hello world", "", "  literal  ", "line\nbreak"];
  const entrypoint = ["/bin/sh", "-c"];
  const editor = page.getByRole("dialog", { name: copy.editor.editTitle, exact: true });
  async function openEditor() {
    await nativeRow.locator(slot("row-action-menu")).getByRole("button").click();
    await page.getByRole("menuitem", { name: copy.actions.edit, exact: true }).click();
    await editor.locator("#native-container-form").waitFor();
    const advanced = editor.getByRole("button", { name: copy.editor.advancedToggle });
    if (await advanced.getAttribute("aria-expanded") !== "true") await advanced.click();
  }
  async function save() {
    const [response] = await Promise.all([
      page.waitForResponse((item) => item.request().method() === "PUT"
        && new URL(item.url()).pathname === "/api/v1/container/containers/nc-edge-namesake"),
      editor.locator(action("save-native-container")).click(),
    ]);
    assert.ok(response.ok(), "Native container config update succeeded");
    await editor.waitFor({ state: "hidden" });
    return response.request().postDataJSON();
  }

  await openEditor();
  await editor.locator("#native-entrypoint").fill(JSON.stringify(entrypoint));
  await editor.locator("#native-args").fill(JSON.stringify(argv));
  await editor.locator("#native-env").fill("KEEP=a=b  \nREMOVE_ME=fixture-only");
  const seeded = await save();
  assert.deepEqual(seeded.config.args, argv);
  assert.deepEqual(seeded.config.env, { KEEP: "a=b  ", REMOVE_ME: "fixture-only" });

  await openEditor();
  assert.deepEqual(JSON.parse(await editor.locator("#native-args").inputValue()), argv);
  await editor.locator("#native-remark").fill("Edited in the regression check");
  await editor.locator("#native-env").fill("KEEP=a=b  ");
  const edited = await save();
  assert.deepEqual(edited.config.entrypoint, entrypoint);
  assert.deepEqual(edited.config.args, argv);
  assert.deepEqual(edited.config.env, { KEEP: "a=b  " });
}

async function captureContainers(page, viewport, locale, name) {
  const screenshotDir = process.env.VISTA_UI_SCREENSHOTS;
  if (screenshotDir && [390, 1920].includes(viewport.width)) {
    fs.mkdirSync(screenshotDir, { recursive: true });
    await page.mouse.move(0, 0);
    await page.screenshot({ path: path.join(screenshotDir, `${viewport.width}-${locale}-containers-${name}.png`), animations: "disabled" });
  }
}

export async function checkLiveRouterTerminal(browser) {
  const dir = path.resolve("dist/web");
  if (!fs.existsSync(path.join(dir, "index.html"))) return;
  const { server, baseUrl } = await startStaticServer(dir);
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 920 } });
    try {
      await context.addInitScript(() => {
        const identity = btoa(JSON.stringify({ sub: "fixture" }));
        localStorage.setItem("landscape_vista_token", `fixture.${identity}.fixture`);
        localStorage.setItem("landscape_vista_locale", "en-US");
      });
      const page = await context.newPage();
      const nativeRequests = [];
      await page.route("**/api/v1/**", async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname.startsWith("/api/v1/container/")) nativeRequests.push(pathname);
        let data = [];
        if (pathname === "/api/v1/docker/service") data = { t: "running" };
        if (pathname === "/api/v1/system/info") data = { landscape_version: "0.29.2" };
        if (pathname.startsWith("/api/v1/docker/") || pathname.startsWith("/api/v1/system/info")) {
          await route.fulfill({ json: { data } });
        } else {
          await route.fulfill({ status: 404, json: { error_id: "fixture.unavailable" } });
        }
      });

      const connections = [];
      const input = [];
      await page.routeWebSocket("**/api/ws/**", (socket) => {
        if (new URL(socket.url()).pathname !== "/api/ws/pty/sessions") return;
        connections.push(socket);
        socket.onMessage((message) => input.push(JSON.parse(message)));
      });
      await page.goto(`${baseUrl}/#/services/containers`, { waitUntil: "networkidle" });
      await page.locator(action("toggle-router-terminal")).click();
      const dock = page.locator(dockSelector);
      const idle = dock.locator('[data-state="idle"]');
      await idle.waitFor();
      assert.equal(connections.length, 0, "Opening the dock alone opens no PTY");
      assert.equal(await page.locator(slot("workbench-view-tabs")).getByRole("button", { name: /^Native/ }).count(), 0);
      assert.deepEqual(nativeRequests, []);
      await idle.locator(action("connect-host-shell")).click();
      const open = dock.locator('[data-state="open"]');
      await open.waitFor();
      assert.equal(connections.length, 1);
      const dimensions = new URL(connections[0].url()).searchParams;
      assert.ok(Number(dimensions.get("cols")) > 120 && Number(dimensions.get("rows")) > 10);
      const prompt = Buffer.from("\x1b[32mfixture@router\x1b[0m$ ");
      connections[0].send(JSON.stringify({ t: "data", data: [...prompt] }));
      await open.getByText(/fixture@router/).first().waitFor();

      const terminalInput = open.locator("textarea");
      await terminalInput.focus();
      await page.keyboard.press("/");
      await page.waitForFunction(() => Boolean(document.activeElement?.closest('[data-terminal-input="true"]')));
      assert.ok(input.some((frame) => frame.t === "data" && frame.data[0] === 47), "Slash reaches the shell as PTY data");
      assert.equal(await page.locator("#containers-search").evaluate((node) => node === document.activeElement), false);
      await dock.locator(action("split-terminal")).click();
      await idle.waitFor();
      assert.equal(connections.length, 1, "A fresh split pane opens idle");
      await idle.locator(action("connect-host-shell")).click();
      await idle.waitFor({ state: "hidden" });
      assert.equal(connections.length, 2, "The second pane connects only after opt-in");
      connections[0].send(JSON.stringify({ t: "exit", msg: "0" }));
      const closed = dock.locator(`${slot("terminal-pane")}[data-state="closed"]`);
      await closed.locator(action("connect-host-shell")).waitFor();
      await closed.getByText(/# session closed/).first().waitFor();
      await page.waitForTimeout(850);
      assert.equal(connections.length, 2, "A closed pane never automatically reconnects");
      await closed.locator(action("connect-host-shell")).click();
      await closed.waitFor({ state: "hidden" });
      assert.equal(connections.length, 3);
      await dock.locator(action("close-terminal")).click();
      await dock.waitFor({ state: "hidden" });
    } finally {
      await context.close();
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

export async function checkServicesFlow(page, baseUrl, viewport, locale, copy) {
  const { domains, servicesGateway: gateway } = copy;
  const gatewayUrl = `${baseUrl}/#/services/gateway`;
  const domainsUrl = `${baseUrl}/#/services/domains`;
  await page.goto(gatewayUrl);
  const rows = page.locator(slot("proxy-rule-row"));
  const nas = rows.filter({ hasText: "nas.example.net" });
  const legacy = rows.filter({ hasText: gateway.mode.legacy_path_prefix });
  const drawer = page.locator(slot("drawer"));
  const dialog = page.locator(slot("dialog"));
  await nas.waitFor();
  await checkLedgerGeometry(page, viewport, "gateway");
  assert.equal(await rows.count(), 12);
  await page.goto(`${gatewayUrl}?host=NAS.Example.Net.`);
  await nas.waitFor();
  assert.equal(await rows.count(), 1);
  const host = nas.getByRole("link", { name: "nas.example.net", exact: true });
  assert.equal(await host.getAttribute("href"), "#/services/domains?domain=nas.example.net");
  await host.click();
  const domainSearch = page.getByRole("searchbox", { name: domains.search });
  await domainSearch.waitFor();
  assert.equal(await domainSearch.inputValue(), "nas.example.net");
  await page.goto(domainsUrl);
  await checkLedgerGeometry(page, viewport, "domains");
  const initialCoverageCount = await page.locator("[data-ledger-row]").count();
  const scope = page.locator(slot("scope-picker")).getByRole("button");
  await scope.click();
  await page.getByRole("option", { name: new RegExp(domains.scope.attention) }).click();
  assert.ok(await page.locator("[data-ledger-row]").count() < initialCoverageCount);
  await scope.click();
  await page.getByRole("option", { name: new RegExp(`^${domains.scope.all}`) }).click();
  assert.equal(await page.locator("[data-ledger-row]").count(), initialCoverageCount);
  const timeline = page.getByRole("region", { name: domains.ruler });
  const toggleTimeline = page.getByRole("button", { name: domains.timeline, exact: true });
  assert.equal(await timeline.count(), 0);
  await toggleTimeline.click();
  await timeline.waitFor();
  await timeline.getByRole("button", { name: /Edge wildcard/ }).click();
  assert.ok(await page.locator("[data-ledger-row]").count() > 0);
  await toggleTimeline.click();
  await timeline.waitFor({ state: "hidden" });

  await page.goto(`${gatewayUrl}?rule=proxy-archive`);
  await legacy.waitFor();
  assert.equal(await rows.count(), 1);
  await page.goto(gatewayUrl);
  await rows.nth(11).waitFor();
  assert.equal(await nas.getByText(gateway.cert.missing, { exact: true }).count(), 0);
  assert.ok(await legacy.getByRole("switch").isDisabled());

  const search = page.getByRole("searchbox", { name: gateway.search });
  await page.keyboard.press("/");
  assert.ok(await search.evaluate((input) => input === document.activeElement));
  await search.fill("/api");
  assert.equal(await rows.count(), 1);
  await search.fill("");
  await nas.getByRole("button", { name: gateway.showPaths.replace("{{name}}", "NAS").replace("{{count}}", "3") }).click();
  const paths = page.locator(slot("proxy-path-row"));
  await paths.first().waitFor();
  assert.equal(await paths.count(), 3);
  await checkRowGutters(rows.or(paths).or(page.locator('[data-ledger-header]')), viewport);

  const certificate = nas.locator('a[href*="?cert="]');
  const certificateHref = await certificate.getAttribute("href");
  await certificate.click();
  await drawer.waitFor();
  assert.equal(new URL(page.url()).hash, certificateHref);
  await drawer.getByRole("button", { name: copy.command.close, exact: true }).click();
  assert.equal(await page.getByRole("button", { name: domains.views.certificates, exact: true }).getAttribute("aria-pressed"), "true");
  await page.goto(gatewayUrl);
  await nas.getByRole("button", { name: /^nas\.example\.net/ }).click();
  await drawer.waitFor();
  assert.equal(Math.round((await drawer.boundingBox()).width), viewport.width === 390 ? 390 : 380);
  await captureService(page, viewport, locale, "gateway-inspector");
  await drawer.getByRole("link", { name: gateway.cert.openDomains }).click();
  await drawer.waitFor({ state: "hidden" });

  const coverage = page.getByRole("button", { name: /^files\.example\.net/ });
  await coverage.click();
  await drawer.getByText("NAS", { exact: true }).waitFor();
  assert.equal(await drawer.getByRole("link", { name: domains.openGateway }).getAttribute("href"), "#/services/gateway?host=files.example.net");
  await captureService(page, viewport, locale, "domains-inspector");
  await drawer.getByRole("button", { name: copy.command.close, exact: true }).click();
  await drawer.waitFor({ state: "hidden" });

  if (viewport.width === 1366 && locale === "en-US") {
    await page.getByRole("button", { name: domains.views.certificates, exact: true }).click();
    await page.getByRole("button", { name: domains.rowActions.replace("{{name}}", "Edge wildcard") }).click();
    await page.getByRole("menuitem", { name: domains.action.edit, exact: true }).click();
    await dialog.getByRole("switch", { name: domains.webGateway, exact: true }).click();
    await captureService(page, viewport, locale, "domains-certificate-editor");
    await dialog.getByRole("button", { name: domains.action.save, exact: true }).click();
    await dialog.waitFor({ state: "hidden" });

    await page.goto(gatewayUrl);
    await nas.getByText(gateway.cert.missing, { exact: true }).waitFor();
    await nas.getByRole("button", { name: gateway.actions.replace("{{name}}", "NAS") }).click();
    await page.getByRole("menuitem", { name: gateway.edit, exact: true }).click();
    const form = dialog.locator(slot("proxy-rule-form"));
    await form.getByRole("textbox", { name: gateway.editor.name, exact: true }).fill("NAS updated");
    const port = form.getByRole("textbox", { name: gateway.editor.port, exact: true }).first();
    const currentPort = await port.inputValue();
    await port.fill("70000");
    await dialog.getByRole("button", { name: gateway.editor.save, exact: true }).click();
    await form.getByText(gateway.editor.validation.port, { exact: true }).waitFor();
    assert.equal(await port.getAttribute("aria-invalid"), "true");
    assert.equal(await port.inputValue(), "70000");
    assert.equal(await form.getByRole("textbox", { name: gateway.editor.name, exact: true }).inputValue(), "NAS updated");
    await port.fill(currentPort);
    await captureService(page, viewport, locale, "gateway-editor");
    const [saved] = await Promise.all([
      page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/rules/proxy-nas")),
      dialog.getByRole("button", { name: gateway.editor.save, exact: true }).click(),
    ]);
    assert.ok(saved.ok());
    const body = saved.request().postDataJSON();
    assert.equal(body.update_at, 1);
    assert.deepEqual(body.match_rule.path_groups.map(({ prefix }) => prefix), ["/api", "/ws", "/static"]);
    assert.equal(body.match_rule.path_groups[0].upstream.request_headers[0].value, "demo-nas-api");
    await dialog.waitFor({ state: "hidden" });

    await page.goto(domainsUrl);
    await coverage.click();
    await drawer.getByText("NAS updated", { exact: true }).waitFor();
    await drawer.getByRole("link", { name: domains.openGateway }).click();
    await rows.filter({ hasText: "NAS updated" }).waitFor();
    await page.goto(gatewayUrl);

    const scenarios = page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first();
    const selectScenario = (id) => scenarios.getByRole("button", { name: copy.preview[id], exact: true }).click();
    await selectScenario("home");
    await rows.nth(4).waitFor({ state: "hidden" });
    assert.equal(await rows.count(), 4);
    await selectScenario("incident");
    const status = page.locator(slot("proxy-status"));
    const lastError = status.getByRole("button", { name: gateway.lastError });
    await lastError.waitFor();
    await status.getByRole("button", { name: gateway.restartLabel }).click();
    await dialog.getByRole("button", { name: gateway.restart, exact: true }).click();
    await lastError.waitFor({ state: "hidden" });
    await selectScenario("onboarding");
    await page.locator(slot("proxy-unavailable")).waitFor();
    await selectScenario("power");
    await rows.nth(11).waitFor();
  } else {
    await page.goto(gatewayUrl);
  }

  await legacy.getByRole("button", { name: gateway.actions.replace("{{name}}", "Archive") }).click();
  assert.equal(await page.getByRole("menuitem", { name: gateway.edit, exact: true }).count(), 0);
  await page.getByRole("menuitem", { name: gateway.delete, exact: true }).click();
  await dialog.waitFor();
  if (viewport.width === 1366 && locale === "en-US") {
    await dialog.getByRole("button", { name: gateway.delete, exact: true }).click();
    await legacy.waitFor({ state: "hidden" });
  } else {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await legacy.count(), 1);
  }
}

async function captureService(page, viewport, locale, name) {
  const screenshotDir = process.env.VISTA_UI_SCREENSHOTS;
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, `${viewport.width}-${locale}-${name}.png`), animations: "disabled" });
}
