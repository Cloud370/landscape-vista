/* global document, window */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { DIST_DEMO_DIR, launchBrowser, loadLocaleCopy, startStaticServer } from "../../scripts/ui-checks/browser.mjs";
import { inspectPageInvariants } from "../../scripts/ui-checks/invariants.mjs";

const enabled = process.env.VISTA_DEVICE_UI === "1";
const viewports = [
  [390, 844], [1024, 768], [1280, 800], [1366, 650], [1440, 900], [1920, 920], [2560, 1440],
];
const locales = ["zh-CN", "en-US"];
const themes = ["light", "dark"];
const workbench = '[data-slot="devices-workbench"]';
const bar = '[data-slot="workbench-bar"]';
const stage = '[data-slot="devices-stage"]';
const row = "[data-ledger-row]";
const lock = '[data-slot="live-lock"]';
const modal = '[data-slot="dialog"][data-size="wide"]';

async function verifyHover(page, target, extraSelectors) {
  const bounds = await target.boundingBox();
  assert.ok(bounds, "Hover target must be visible");
  await page.mouse.move(0, 0);

  await target.evaluate((element, selectors) => {
    const elements = new Set(selectors.map((selector) => document.querySelector(selector)).filter(Boolean));
    for (let node = element; node; node = node.parentElement) elements.add(node);
    const read = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x, y, width, height];
    };
    const measures = [...elements].map((node) => [node, read(node)]);
    let max = 0;
    let changed = null;
    let running = true;
    const sample = () => {
      for (const [node, before] of measures) {
        const deltas = read(node).map((value, index) => Math.abs(value - before[index]));
        const delta = Math.max(...deltas);
        if (delta > max) {
          max = delta;
          changed = node.getAttribute("data-slot") || node.tagName;
        }
      }
      if (running) window.requestAnimationFrame(sample);
    };
    window.__finishDeviceHoverTest = () => {
      running = false;
      sample();
      return { max, changed };
    };
    window.requestAnimationFrame(sample);
  }, extraSelectors);

  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  assert.ok(await target.evaluate((element) => element.matches(":hover")), "Pointer must reach the measured target");
  // Sample through the tooltip's entrance and exit, including its configured 250 ms delay.
  await page.waitForTimeout(320);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(60);
  const { max, changed } = await page.evaluate(() => window.__finishDeviceHoverTest());
  assert.equal(max, 0, `Hover changed ${changed} by ${max}px`);
  return max;
}

async function populate55Devices(page, rowCount) {
  assert.ok(rowCount < 20);
  const targetId = await page.evaluate(async (count) => {
    const devices = Array.from({ length: count }, (_, index) => {
      const number = index + 1;
      const macTail = number.toString(16).padStart(2, "0");
      return {
        name: `Wave test ${String(number).padStart(2, "0")}`,
        mac: `02:ee:d0:00:00:${macTail}`,
        tag_ids: [],
      };
    });
    const responses = await Promise.all(devices.map((data) => window.fetch("/api/v1/devices/all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })));
    if (responses.some((response) => !response.ok)) throw new Error("Unable to seed demo device inventory");
    const result = await window.fetch("/api/v1/devices/all").then((response) => response.json());
    return result.data.find((device) => device.name === devices.at(-1).name)?.id;
  }, 55 - rowCount);
  assert.ok(targetId);
  await page.locator('[data-action="refresh-devices"]').click();
  await page.locator(row).nth(19).waitFor();
  return targetId;
}

async function verifyFilteredDeepLink(page, id) {
  const search = page.locator('[data-slot="query-search"] input');
  await search.fill("Wave test");
  await search.blur();
  await page.waitForURL(/q=Wave(?:%20|\+)test/);
  await page.locator(row).nth(19).waitFor();
  assert.equal(await page.locator(`[data-row-id="device:${id}"]`).count(), 0);
  const filterUrl = new URL(page.url()).hash;
  const scrollY = await page.evaluate(() => { window.scrollTo(0, 360); return window.scrollY; });
  assert.ok(scrollY > 0);
  await page.evaluate((targetId) => {
    window.location.hash += `&device=${encodeURIComponent(targetId)}`;
  }, id);
  const dialog = page.locator(modal);
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Wave test/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, filterUrl);
  assert.equal(await search.inputValue(), "Wave test");
  assert.equal(await page.evaluate(() => window.scrollY), scrollY);
  await search.fill("");
  await search.blur();
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function verifySaveFailure(page, copy) {
  await page.locator('[data-action="add-device"]').click();
  const dialog = page.locator(modal);
  await dialog.waitFor();
  const name = dialog.locator("#device-name");
  const mac = dialog.locator("#device-mac");
  const remark = dialog.locator("#device-remark");
  await name.fill("Draft switch");
  await mac.fill("invalid");
  await remark.fill("Retain this draft");
  await dialog.locator('[data-action="save-device"]').click();
  await dialog.getByText(copy.devices.modal.validation.mac, { exact: true }).waitFor();
  assert.equal(await mac.getAttribute("aria-invalid"), "true");
  assert.equal(await name.inputValue(), "Draft switch");
  assert.equal(await mac.inputValue(), "invalid");
  assert.equal(await remark.inputValue(), "Retain this draft");
  await mac.fill("02:cc:30:00:00:30");
  await dialog.locator('[data-action="save-device"]').click();
  await dialog.getByText(copy.devices.modal.errors.macExists, { exact: true }).waitFor();
  assert.equal(await mac.getAttribute("aria-invalid"), "true");
  assert.equal(await remark.inputValue(), "Retain this draft");
  const cancel = await dialog.getByRole("button", { name: copy.forms.cancel, exact: true }).boundingBox();
  const save = await dialog.locator('[data-action="save-device"]').boundingBox();
  assert.ok(cancel.x < save.x);
  assert.equal(cancel.y, save.y);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

test("devices workbench has zero hover shift across viewports, locales and themes", { skip: !enabled, concurrency: 4 }, async (suite) => {
  const { server, baseUrl } = await startStaticServer(DIST_DEMO_DIR);
  suite.after(() => new Promise((resolve) => server.close(resolve)));
  const browser = await launchBrowser();
  suite.after(() => browser.close());
  const shots = process.env.VISTA_DEVICE_SCREENSHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });

  for (const [width, height] of viewports) {
    const tasks = locales.flatMap((locale) => themes.map((theme) => suite.test(
      `${width}x${height} ${locale} ${theme}`, { timeout: 60_000 }, async (surface) => {
        const viewport = { width, height };
        const copy = loadLocaleCopy(locale);
        const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
        surface.after(() => context.close());
        const custom = width === 1440 && locale === "en-US" && theme === "dark";
        await context.addInitScript(({ language, mode, custom }) => {
          window.localStorage.setItem("landscape_vista_locale", language);
          window.localStorage.setItem("landscape_vista_mock_scenario", "power");
          window.localStorage.setItem("landscape_vista_appearance_v1", JSON.stringify({
            mode, palette: custom ? "pine" : "vista", custom, contrast: custom ? 115 : 100,
            opacity: custom ? 65 : 80, light: {}, dark: custom ? { accent: "#7aaf9f" } : {},
          }));
        }, { language: locale, mode: theme, custom });
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));
        await page.goto(`${baseUrl}/#/devices`);
        await page.locator(workbench).waitFor();
        await page.evaluate(() => document.fonts.ready);
        const html = page.locator("html");
        assert.equal(await html.evaluate((element) => element.classList.contains("dark")), theme === "dark");
        assert.equal(await html.getAttribute("data-vista-palette"), custom ? "pine" : "vista");
        if (custom) assert.equal(await html.evaluate((element) => element.style.getPropertyValue("--vista-glass-opacity")), "65%");
        assert.equal(await page.locator(stage).count(), 0);

        const track = [workbench, bar, stage, row, lock];
        const first = page.locator(row).first();
        const firstBounds = await first.boundingBox();
        const barBounds = await page.locator(bar).boundingBox();
        if (width >= 1024) {
          const rem = await html.evaluate((element) => Number.parseFloat(window.getComputedStyle(element).fontSize));
          assert.equal(barBounds.height, rem * 3);
          assert.equal(firstBounds.y, rem * 8);
          assert.ok(firstBounds.height >= rem * 3.25 && firstBounds.height <= rem * 3.75);
        }
        assert.deepEqual(await inspectPageInvariants(page, viewport), []);

        const shot = async (name) => {
          if (shots && [390, 1366, 1920].includes(width) && locale === "zh-CN") {
            await page.screenshot({ path: path.join(shots, `${width}-${theme}-${name}.png`), animations: "disabled" });
          }
        };
        await shot("ledger");

        const largeInventory = width === 1366 && locale === "zh-CN" && theme === "light";
        const targetId = largeInventory ? await populate55Devices(page, await page.locator(row).count()) : null;
        let max = await verifyHover(page, first, track);
        max = Math.max(max, await verifyHover(page, page.locator(lock), track));
        await page.locator('[data-action="toggle-subnet-pulse"]').click();
        const panel = page.locator(stage);
        await panel.waitFor();
        const subnet = panel.locator('[data-slot="subnet-pulse-row"]').first();
        max = Math.max(max, await verifyHover(page, subnet.locator('[data-action="filter-subnet"]'), track));
        for (const slot of [1, 12, 24]) {
          max = Math.max(max, await verifyHover(page, subnet.locator(`[data-scan-slot="${slot}"]`), track));
        }
        assert.deepEqual(await inspectPageInvariants(page, viewport), []);
        await shot("pulse");
        const subnetFilter = subnet.locator('[data-action="filter-subnet"]');
        await subnetFilter.click();
        await page.waitForURL((url) => new URLSearchParams(url.hash.split("?")[1]).has("iface"));
        await subnet.locator('[data-action="filter-subnet"][aria-pressed="true"]').waitFor();
        await subnetFilter.click();
        await page.waitForURL((url) => !new URLSearchParams(url.hash.split("?")[1]).has("iface"));
        await subnet.locator('[data-action="filter-subnet"][aria-pressed="false"]').waitFor();
        await page.locator('[data-action="toggle-subnet-pulse"]').click();
        await panel.waitFor({ state: "hidden" });

        if (targetId) {
          const picker = page.locator('[data-slot="scope-picker"] button[popovertarget]');
          await picker.click();
          await page.getByRole("option", { name: /Home LAN/ }).click();
          assert.ok(await page.locator(row).count() < 20);
          await picker.click();
          await page.getByRole("option", { name: copy.devices.scope.all }).click();
          await verifyFilteredDeepLink(page, targetId);
        }
        await verifySaveFailure(page, copy);
        const tvRow = page.locator('[data-row-id="device:dev-tv"]');
        await (width >= 768 ? tvRow.locator("td").first() : tvRow).click();
        await page.locator(modal).waitFor();
        await page.locator('[data-presence-slot="12"]').waitFor();
        await page.locator('[data-presence-slot="12"]').scrollIntoViewIfNeeded();
        await verifyHover(page, page.locator('[data-presence-slot="12"]'), [modal, '[data-slot="presence-ribbon"]']);
        assert.deepEqual(await inspectPageInvariants(page, viewport), []);
        await shot("modal");
        assert.deepEqual(pageErrors, []);
        surface.diagnostic(`First row y=${firstBounds.y.toFixed(2)}px, maximum hover delta=${max.toFixed(2)}px${largeInventory ? ", 55-device inventory" : ""}`);
      },
    )));
    await Promise.all(tasks);
  }

  await suite.test("device ledger and subnet pulse render in every demo scenario", async (surface) => {
    const viewport = { width: 1366, height: 650 };
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    surface.after(() => context.close());
    const page = await context.newPage();
    const copy = loadLocaleCopy("zh-CN");
    await page.addInitScript(() => window.localStorage.setItem("landscape_vista_locale", "zh-CN"));
    await page.goto(`${baseUrl}/#/devices`);
    const scenarios = page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first();
    for (const name of ["onboarding", "home", "power", "incident"]) {
      await scenarios.getByRole("button", { name: copy.preview[name], exact: true }).click();
      await page.waitForLoadState("networkidle");
      await page.locator(row).first().waitFor();
      assert.deepEqual(await inspectPageInvariants(page, viewport), []);
      await page.locator('[data-action="toggle-subnet-pulse"]').click();
      await page.locator(stage).waitFor();
      assert.deepEqual(await inspectPageInvariants(page, viewport), []);
      await page.locator('[data-action="toggle-subnet-pulse"]').click();
    }
  });
});
