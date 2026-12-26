/* global document, getComputedStyle, window */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startStaticServer } from "./browser.mjs";

const slot = (name) => `[data-slot="${name}"]`;
const action = (name) => `[data-action="${name}"]`;
const dockSelector = slot("router-terminal-dock");

async function checkRowGutters(rows, viewport) {
  const expected = viewport.width >= 640 ? 20 : 16;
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
    assert.ok(rowBox.height >= rem * 3.25, `${route} row height ${rowBox.height}`);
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
    return { height: bar.getBoundingClientRect().height, expectedHeight: rootFont * (window.matchMedia("(min-width: 48rem)").matches ? 2.25 : 2.5), radios,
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
  const dock = page.locator(dockSelector);
  const canvas = dock.locator(slot("terminal-canvas"));
  const emulators = canvas.locator('.xterm-helper-textarea');
  const desktop = viewport.width >= 768;
  assert.equal(await dock.count(), 0, "Dock is mounted on first use");
  await page.locator(action("toggle-router-terminal")).click();
  const demo = canvas.locator(`${slot("terminal-pane")}[data-state="demo"]`);
  await demo.getByText(/root@router-host/).first().waitFor();
  const dockBox = await dock.boundingBox();
  assert.equal(Math.round(dockBox.height), 320);
  assert.equal(Math.round(dockBox.y + dockBox.height), viewport.height - (desktop ? 0 : 56));
  assert.equal(Math.round((await dock.locator(slot("terminal-toolbar")).boundingBox()).height), 40);
  assert.equal(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))), true);
  if (desktop) {
    await dock.locator(action("split-terminal")).click();
  } else {
    assert.equal(await dock.locator(action("split-terminal")).count(), 0);
    assert.equal(await dock.locator(action("switch-terminal-edge")).count(), 0);
    await dock.locator(slot("terminal-keybar")).waitFor();
    await dock.locator(action("new-terminal-session")).click();
  }
  await demo.nth(1).getByText(/root@router-host/).first().waitFor();
  assert.equal(await emulators.count(), 2);
  if (desktop) await checkSplitGeometry(demo, false);
  else assert.equal(await canvas.locator(`${slot("terminal-pane")}:visible`).count(), 1);
  assert.equal(await ptyRequests, 0, "Demo sessions use a read-only transcript");

  const separator = dock.getByRole("separator");
  const resize = await separator.boundingBox();
  await page.mouse.move(resize.x + resize.width / 2, resize.y + 3);
  await page.mouse.down();
  await page.mouse.move(resize.x + resize.width / 2, resize.y - 21);
  await page.mouse.up();
  assert.equal(Math.round((await dock.boundingBox()).height), 344);
  await dock.locator(action("maximize-terminal")).click();
  assert.ok((await dock.boundingBox()).height > 344);
  await dock.locator(action("maximize-terminal")).click();
  assert.equal(Math.round((await dock.boundingBox()).height), 344);
  if (desktop) {
    await dock.locator(action("switch-terminal-edge")).click();
    await checkSplitGeometry(demo, true);
    const width = Math.round((await dock.boundingBox()).width);
    await separator.press("ArrowLeft");
    assert.equal(Math.round((await dock.boundingBox()).width), width + 24);
    await dock.locator(action("switch-terminal-edge")).click();
    await checkSplitGeometry(demo, false);
    assert.equal(Math.round((await dock.boundingBox()).height), 344);
    await dock.locator(action("switch-terminal-edge")).click();
    assert.equal(Math.round((await dock.boundingBox()).width), width + 24);
    await dock.locator(action("switch-terminal-edge")).click();
  }
  await captureContainers(page, viewport, locale, "terminal");
  await dock.locator(action("close-terminal")).click();
  await dock.waitFor({ state: "hidden" });
  assert.equal(await emulators.count(), 2, "Hiding retains both xterm instances");
  await page.locator(action("toggle-terminal-header")).click();
  await demo.nth(1).waitFor();
  await dock.locator(action("close-terminal")).click();
  await dock.waitFor({ state: "hidden" });
  page.off("websocket", countPty);
}

async function checkSplitGeometry(panes, stacked) {
  const [a, b] = await Promise.all([panes.nth(0).boundingBox(), panes.nth(1).boundingBox()]);
  assert.ok(a && b);
  if (stacked) {
    const [top, bottom] = a.y <= b.y ? [a, b] : [b, a];
    assert.ok(Math.abs(top.x - bottom.x) <= 1 && Math.abs(top.y + top.height - bottom.y) <= 2, "Split panes stack vertically");
  } else {
    const [left, right] = a.x <= b.x ? [a, b] : [b, a];
    assert.ok(Math.abs(left.y - right.y) <= 1 && Math.abs(left.x + left.width - right.x) <= 2, "Split panes sit side by side");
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

async function installPtyFixture(page) {
  await page.addInitScript(() => {
    const identity = btoa(JSON.stringify({ sub: "fixture" }));
    localStorage.setItem("landscape_vista_token", `fixture.${identity}.fixture`);
    localStorage.setItem("landscape_vista_locale", "en-US");
  });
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
  const disconnected = [];
  await page.routeWebSocket("**/api/ws/**", (socket) => {
    if (new URL(socket.url()).pathname !== "/api/ws/pty/sessions") return;
    const session = connections.length;
    connections.push(socket);
    socket.onMessage((message) => input.push({ session, ...JSON.parse(message) }));
    socket.onClose(() => disconnected.push(session));
  });
  return { nativeRequests, connections, input, disconnected };
}

export async function checkMobileRouterTerminal(browser, baseUrl) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
  });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
      Object.defineProperty(window, "visualViewport", { value: viewport });
    });
    const { connections, input } = await installPtyFixture(page);
    await page.goto(`${baseUrl}/#/devices`);
    const header = page.locator(action("toggle-terminal-header"));
    await header.tap();
    const dock = page.locator(dockSelector);
    const pane = dock.locator(`${slot("terminal-pane")}[data-state="open"]:visible`);
    await pane.waitFor();
    const field = pane.locator("textarea");
    assert.equal(await field.evaluate((node) => getComputedStyle(node).fontSize), "16px");
    for (const attribute of ["autocapitalize", "autocorrect", "autocomplete"]) {
      assert.equal(await field.getAttribute(attribute), "off");
    }
    assert.equal(await field.getAttribute("spellcheck"), "false");
    assert.equal(await dock.locator(action("split-terminal")).count(), 0);
    assert.equal(await dock.locator(action("switch-terminal-edge")).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    const bottom = () => dock.evaluate((node) => Math.round(node.getBoundingClientRect().bottom));
    assert.equal(await bottom(), 788);
    const initialRows = Number(new URL(connections[0].url()).searchParams.get("rows"));
    await field.focus();
    await page.evaluate(() => {
      Object.assign(window.visualViewport, { height: 300, offsetTop: 53 });
      window.visualViewport.dispatchEvent(new Event("resize"));
    });
    assert.equal(await bottom(), 353);
    await page.evaluate(() => {
      Object.assign(window.visualViewport, { offsetTop: 77 });
      window.visualViewport.dispatchEvent(new Event("scroll"));
    });
    assert.equal(await bottom(), 377);
    assert.ok(await dock.evaluate((node) => node.getBoundingClientRect().top >= 77));
    const key = (id) => pane.locator(`[data-terminal-key="${id}"]`);
    await key("control").tap();
    assert.equal(await key("control").getAttribute("aria-pressed"), "true");
    await page.keyboard.type("d");
    assert.equal(await key("control").getAttribute("aria-pressed"), "false");
    await key("escape").tap();
    await key("tab").tap();
    await key("up").tap();
    await key("down").tap();
    await key("left").tap();
    await key("right").tap();
    await key("interrupt").tap();
    await key("tilde").tap();
    await key("pipe").tap();
    await key("slash").tap();
    await key("dash").tap();
    assert.ok(await field.evaluate((node) => document.activeElement === node), "Touch keys retain the keyboard focus");
    const keyEvents = input.filter((frame) => frame.t === "data").map((frame) => Buffer.from(frame.data).toString());
    assert.deepEqual(keyEvents, ["\x04", "\x1b", "\t", "\x1b[A", "\x1b[B", "\x1b[D", "\x1b[C", "\x03", "~", "|", "/", "-"]);
    assert.ok(input.some((frame) => frame.t === "size" && frame.size.rows < initialRows), "The PTY fits above the keyboard");
    assert.equal(connections.length, 1);
    await page.evaluate(() => {
      Object.assign(window.visualViewport, { height: window.innerHeight, offsetTop: 0 });
      window.visualViewport.dispatchEvent(new Event("resize"));
    });
    assert.equal(await bottom(), 788);
    await dock.locator(action("new-terminal-session")).tap();
    await pane.filter({ has: page.locator('textarea[aria-label="Terminal 2"]') }).waitFor();
    assert.equal(await pane.count(), 1);
    assert.equal(connections.length, 2);

    await page.setViewportSize({ width: 844, height: 390 });
    await dock.and(page.locator('[data-touch="true"]')).waitFor();
    await dock.locator(action("switch-terminal-edge")).waitFor();
    await pane.locator(slot("terminal-keybar")).waitFor();
    assert.equal(await field.evaluate((node) => getComputedStyle(node).fontSize), "16px");
    await page.evaluate(() => {
      Object.assign(window.visualViewport, { height: 180, offsetTop: 27 });
      window.visualViewport.dispatchEvent(new Event("resize"));
    });
    assert.equal(await bottom(), 207);
  } finally {
    await context.close();
  }
}

export async function checkLiveRouterTerminal(browser) {
  const dir = path.resolve("dist/web");
  if (!fs.existsSync(path.join(dir, "index.html"))) return;
  const { server, baseUrl } = await startStaticServer(dir);
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 920 } });
    try {
      const page = await context.newPage();
      const { connections, input, disconnected, nativeRequests } = await installPtyFixture(page);

      const dock = page.locator(dockSelector);
      const open = dock.locator(`${slot("terminal-pane")}[data-state="open"]:visible`);
      const headerEntry = page.locator(action("toggle-terminal-header"));
      const unloadAllowed = () => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
      function write(session, text) {
        connections[session].send(JSON.stringify({ t: "data", data: [...Buffer.from(text)] }));
      }

      await page.goto(`${baseUrl}/#/services/containers?guide=routerHostPty`);
      await page.locator('[data-guide="routerHostPty"][aria-expanded="true"]').waitFor();
      assert.equal(await dock.count(), 0);
      assert.equal(connections.length, 0, "Opening the host PTY guide never starts a session");
      await page.keyboard.press("Escape");
      await page.waitForURL((url) => !url.hash.includes("guide="));
      await page.goto(`${baseUrl}/#/devices`);
      await headerEntry.waitFor();
      assert.equal(await unloadAllowed(), true);
      const loadedXterm = await page.evaluate(() => performance.getEntriesByType("resource")
        .some(({ name }) => /RouterTerminalDock|xterm/.test(name)));
      assert.equal(loadedXterm, false);
      await page.keyboard.press("Control+`");
      await open.waitFor();
      assert.equal(connections.length, 1, "Opening outside Containers immediately connects");
      const dimensions = new URL(connections[0].url()).searchParams;
      assert.ok(Number(dimensions.get("cols")) > 120 && Number(dimensions.get("rows")) > 10);
      assert.equal(await unloadAllowed(), false);

      write(0, "\x1b[32mfixture@router\x1b[0m$ ");
      await open.getByText(/fixture@router/).first().waitFor();
      const terminalInput = open.locator("textarea");
      await terminalInput.focus();
      await page.keyboard.press("/");
      await page.keyboard.press("Control+`");
      assert.ok(await dock.isVisible(), "Shortcut defers to xterm input");
      assert.ok(input.some((frame) => frame.session === 0 && frame.t === "data" && frame.data[0] === 47));

      await dock.locator(action("terminal-settings")).click();
      await page.getByRole("textbox", { name: "Shell", exact: true }).fill("sh");
      await page.keyboard.press("Escape");
      await dock.locator(action("split-terminal")).click();
      await open.nth(1).waitFor();
      assert.equal(connections.length, 2, "The second pane connects automatically");
      assert.equal(new URL(connections[1].url()).searchParams.get("shell"), "sh");
      await checkSplitGeometry(open, false);
      await page.setViewportSize({ width: 844, height: 390 });
      await open.nth(1).waitFor({ state: "hidden" });
      assert.equal(await dock.locator(slot("terminal-pane")).count(), 2);
      assert.equal(connections.length, 2);
      assert.deepEqual(disconnected, []);
      await page.setViewportSize({ width: 1920, height: 920 });
      await open.nth(1).waitFor();
      await open.nth(1).locator("textarea").press("a");
      await dock.locator(action("split-terminal")).click();
      assert.equal(await open.count(), 1);
      await dock.locator(action("split-terminal")).click();
      await open.nth(1).waitFor();
      assert.equal(connections.length, 2, "Re-enabling the split reuses the existing session");

      await dock.locator(action("switch-terminal-edge")).click();
      await checkSplitGeometry(open, true);
      assert.equal(connections.length, 2, "Docking does not replace either WebSocket");

      await page.goto(`${baseUrl}/#/services/containers`);
      await page.locator(action("toggle-router-terminal")).waitFor();
      await open.nth(0).getByText(/fixture@router/).first().waitFor();
      assert.equal(connections.length, 2);
      assert.equal(await page.locator(slot("workbench-view-tabs")).getByRole("button", { name: /^Native/ }).count(), 0);
      assert.deepEqual(nativeRequests, []);
      assert.ok(input.some((frame) => frame.session === 1 && frame.t === "data" && frame.data[0] === 97), "Split input stays in its own WebSocket");
      assert.ok(input.some((frame) => frame.session === 0 && frame.t === "size" && frame.size.cols < Number(dimensions.get("cols"))));

      await dock.locator(action("close-terminal")).click();
      await dock.waitFor({ state: "hidden" });
      await headerEntry.locator('[data-terminal-indicator="live"]').waitFor();
      assert.deepEqual(disconnected, []);
      write(0, "\r\nbackground output");
      await headerEntry.locator('[data-terminal-indicator="unread"]').waitFor();
      await page.locator(action("toggle-router-terminal")).click();
      await open.nth(0).getByText(/background output/).first().waitFor();
      await headerEntry.locator('[data-terminal-indicator="live"]').waitFor();
      assert.equal(connections.length, 2);

      connections[0].send(JSON.stringify({ t: "exit", msg: "0" }));
      const closed = dock.locator(`${slot("terminal-pane")}[data-state="closed"]`);
      await closed.locator(action("reconnect-host-shell")).waitFor();
      await closed.getByText(/background output/).first().waitFor();
      await page.waitForTimeout(750);
      assert.equal(connections.length, 2, "A closed pane waits for explicit reconnect");
      await closed.locator(action("reconnect-host-shell")).click();
      await open.nth(1).waitFor();
      assert.equal(connections.length, 3);
      await dock.locator(action("close-terminal-session")).nth(1).click();
      assert.equal(await open.count(), 1);
      await dock.locator(action("new-terminal-session")).click();
      await open.waitFor();
      assert.equal(connections.length, 4);
      await dock.locator(action("terminal-settings")).click();
      await page.getByRole("button", { name: "Disconnect all sessions" }).click();
      await dock.waitFor({ state: "hidden" });
      assert.equal(await dock.locator(slot("terminal-pane")).count(), 0);
      await page.waitForFunction(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
      assert.deepEqual([...new Set(disconnected)].sort(), [0, 1, 2, 3]);

      await page.keyboard.press("Control+k");
      const command = page.locator(slot("drawer")).getByRole("textbox");
      await command.fill("terminal");
      await page.locator(action("open-terminal-command")).click();
      await open.waitFor();
      assert.equal(connections.length, 5);
      await connections[4].close({ code: 1011, reason: "fixture transport failure" });
      const interrupted = dock.locator(`${slot("terminal-pane")}[data-state="error"]`);
      await interrupted.locator(action("reconnect-host-shell")).click();
      await open.waitFor();
      assert.equal(connections.length, 6);
      await page.locator(slot("sidebar")).getByRole("button", { name: "Sign out" }).click();
      await page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out" }).click();
      await page.waitForURL(/#\/login/);
      assert.ok(disconnected.includes(5), "Signing out closes the remaining PTY");
      assert.equal(await unloadAllowed(), true);
    } finally {
      await context.close();
    }
    await checkMobileRouterTerminal(browser, baseUrl);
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
  const gatewayScopeUrl = page.url();
  await nas.getByText("nas.example.net", { exact: true }).click();
  const inspector = page.locator(slot("proxy-inspector"));
  await inspector.waitFor();
  assert.equal(page.url(), gatewayScopeUrl);
  const domain = inspector.getByRole("listitem").filter({ hasText: "nas.example.net" })
    .getByRole("link", { name: gateway.cert.openDomain, exact: true });
  assert.equal(await domain.getAttribute("href"), "#/services/domains?domain=nas.example.net");
  await domain.click();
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
  await timeline.waitFor();
  assert.equal(await toggleTimeline.getAttribute("aria-expanded"), "true");
  await timeline.getByRole("heading", { name: domains.rulerTitle }).waitFor();
  const controlsBox = await timeline.locator(slot("certificate-expiry-controls")).boundingBox();
  const scaleBox = await timeline.locator(slot("certificate-expiry-scale")).boundingBox();
  assert.ok(scaleBox.y >= controlsBox.y + controlsBox.height + 8, "Filters have a separate row above the scale");
  const ticks = await timeline.locator(slot("certificate-expiry-tick")).evaluateAll((nodes) =>
    nodes.map((node) => [node.getBoundingClientRect().left, node.getBoundingClientRect().right]));
  assert.equal(ticks.length, 5);
  assert.ok(ticks.every(([left], index) => index === 0 || left >= ticks[index - 1][1]), "Expiry labels do not collide");
  await timeline.getByRole("button", { name: /Edge wildcard/ }).click();
  assert.ok(await page.locator("[data-ledger-row]").count() > 0);
  await toggleTimeline.click();
  await timeline.waitFor({ state: "hidden" });
  await toggleTimeline.click();
  await timeline.waitFor();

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

  const proxyUrl = page.url();
  await nas.getByText(new RegExp(`^${gateway.cert.days.replace("{{count}}", "\\d+")}$`)).click();
  await inspector.waitFor();
  assert.equal(page.url(), proxyUrl);
  const certificate = inspector.getByRole("listitem").filter({ hasText: "nas.example.net" })
    .getByRole("link", { name: gateway.cert.openCertificate, exact: true });
  const certificateHref = await certificate.getAttribute("href");
  await certificate.click();
  await drawer.filter({ hasNot: inspector }).waitFor();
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
