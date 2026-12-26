/* global document, getComputedStyle */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startStaticServer } from "./browser.mjs";

const slot = (name) => `[data-slot="${name}"]`;
const action = (name) => `[data-action="${name}"]`;
const dockSelector = slot("router-terminal-dock");

export async function checkContainersFlow(page, baseUrl, viewport, locale, copy) {
  const { containers } = copy;
  await page.goto(`${baseUrl}/#/services/containers`, { waitUntil: "networkidle" });
  const workbench = page.locator(slot("containers-workbench"));
  const row = page.locator(slot("docker-ledger-row")).filter({ hasText: "edge-proxy" });
  await row.waitFor();
  if (viewport.width >= 768) {
    assert.equal(Math.round((await row.boundingBox()).height), 52);
    assert.equal(Math.round((await page.locator(slot("containers-stage")).boundingBox()).height), 52);
  }

  const registered = row.locator(slot("netns-flows-link"));
  assert.equal(await registered.getAttribute("href"), "#/network/flows");
  await row.locator(action("inspect-docker")).click();
  const drawer = page.locator(slot("drawer"));
  await drawer.waitFor();
  assert.match(await drawer.innerText(), /d0c1a1f489ab31c074a29b8e1100a001/);
  if (viewport.width >= 768) assert.equal(Math.round((await drawer.boundingBox()).width), 380);
  await captureContainers(page, viewport, locale, "inspector");
  await drawer.getByRole("button", { name: containers.ledger.closeInspector }).click();
  await drawer.waitFor({ state: "hidden" });

  await page.locator(slot("containers-runtime-tabs")).getByRole("tab").first().focus();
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

  await workbench.getByRole("tab", { name: containers.tabs.images, exact: true }).click();
  await page.locator(slot("containers-pull-bar")).waitFor();
  await page.locator('[data-ledger="native-images"]').waitFor();
  assert.equal(await page.locator('[data-ledger="native-images"]').getByRole("columnheader").count(), 3);
  await workbench.getByRole("tab", { name: containers.tabs.networks, exact: true }).click();
  await page.locator('[data-ledger="native-networks"]').getByRole("switch").first().waitFor();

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
  const canvasBox = await canvas.boundingBox();
  assert.equal(Math.round(dockBox.height), 300);
  assert.ok(Math.abs(dockBox.y + dockBox.height - viewport.height) <= 1, "Dock reaches the viewport bottom");
  assert.equal(await dock.evaluate((node) => getComputedStyle(node).boxShadow), "none");
  if (viewport.width >= 1400) {
    const area = canvasBox.width * canvasBox.height / (dockBox.width * dockBox.height) * 100;
    assert.ok(area >= 88, `Terminal canvas occupies only ${area.toFixed(2)}%`);
    console.log(`  Terminal canvas · ${viewport.width}px · ${locale} · ${area.toFixed(2)}%`);
  }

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
      assert.equal(await page.getByRole("tab", { name: "Native", exact: true }).count(), 0);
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
