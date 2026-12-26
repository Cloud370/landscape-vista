/* global window */
import assert from "node:assert/strict";
import { capturePage } from "./browser.mjs";

export async function checkSidebarFlow(page, baseUrl, viewport, locale, copy) {
  await page.goto(`${baseUrl}/#/`);
  const sidebar = page.locator('[data-slot="sidebar"]');
  const toggle = page.locator('[data-slot="sidebar-toggle"]:visible');
  await sidebar.waitFor({ state: "attached" });
  if (viewport.width < 768) {
    assert.equal(await sidebar.isVisible(), false);
    assert.equal(await toggle.count(), 0);
    assert.equal(await page.locator("nav.fixed a").count(), 5);
    return;
  }

  async function checkMode(mode, width) {
    await sidebar.and(page.locator(`[data-mode="${mode}"]`)).waitFor({ state: "attached" });
    assert.equal(await sidebar.evaluate((el) => el.getBoundingClientRect().width), width);
  }

  await checkMode(...(viewport.width < 1280 ? ["rail", 56] : ["expanded", 236]));
  if (viewport.width !== 1024) return;
  const switchViewport = (width) => page.setViewportSize({ width, height: viewport.height });
  await switchViewport(1280);
  await checkMode("expanded", 236);
  await dragTo(320);
  await checkMode("expanded", 280);
  await switchViewport(viewport.width);
  await checkMode("rail", 56);
  await switchViewport(1280);
  await checkMode("expanded", 280);
  await page.evaluate(() => window.localStorage.removeItem("landscape_vista_sidebar_v1"));
  await switchViewport(viewport.width);
  await page.reload();
  await checkMode("rail", 56);
  await page.locator('[data-guide="cores"]').waitFor();
  await capturePage(page, viewport, locale, "sidebar-rail");

  const scenarios = page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first();
  for (const scenario of ["onboarding", "home", "incident", "power"]) {
    const button = scenarios.getByRole("button", { name: copy.preview[scenario], exact: true });
    if (await button.getAttribute("aria-pressed") !== "true") {
      await Promise.all([
        page.waitForResponse((response) => response.url().includes("/api/v1/") && response.ok()),
        button.click(),
      ]);
    }
    await button.and(page.locator('[aria-pressed="true"]')).waitFor();
    await checkMode("rail", 56);
  }

  const devices = sidebar.getByRole("link", { name: copy.nav.devices });
  await devices.hover();
  const tip = page.getByRole("tooltip", { name: copy.nav.devices });
  await tip.waitFor();
  assert.ok((await tip.boundingBox()).x >= 50);

  await toggle.press("Enter");
  await checkMode("hidden", 0);
  await toggle.and(page.locator("header button:focus")).waitFor();
  await capturePage(page, viewport, locale, "sidebar-hidden");
  await toggle.press("Enter");
  await checkMode("expanded", 236);
  await toggle.and(sidebar.locator("button:focus")).waitFor();
  await capturePage(page, viewport, locale, "sidebar-expanded");

  async function dragTo(x) {
    const { x: left, y, width } = await sidebar.locator('[data-slot="sidebar-splitter"]').boundingBox();
    await page.mouse.move(left + width / 2, y + 150);
    await page.mouse.down();
    await page.mouse.move(x, y + 150, { steps: 8 });
    await page.mouse.up();
  }

  await dragTo(259);
  const resized = await sidebar.evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(resized >= 256 && resized <= 262, `Unexpected drag width ${resized}`);
  await page.reload();
  await checkMode("expanded", resized);
  await dragTo(100);
  await checkMode("rail", 56);
  await dragTo(20);
  await checkMode("hidden", 0);
  await page.reload();
  await checkMode("hidden", 0);
  await toggle.click();
  await checkMode("expanded", resized);

  await page.evaluate(() => window.localStorage.removeItem("landscape_vista_sidebar_v1"));
  await page.reload();
  await checkMode("rail", 56);
}

export async function checkColdWorkspaceNavigation(page, baseUrl, copy) {
  await page.goto(`${baseUrl}/#/network/geo`);
  const previous = page.locator('[data-slot="geo-workbench"]');
  const sectionNav = page.locator('[data-slot="section-subnav"]');
  await previous.waitFor();

  const pattern = "**/assets/DnsWorkbench-*.js";
  const { promise: chunkDelay, resolve: releaseChunk } = Promise.withResolvers();
  await page.context().route(pattern, async (route) => {
    await chunkDelay;
    await route.continue();
  });
  const destination = sectionNav.locator('a[href="#/network/dns"]');
  const progress = page.getByRole("progressbar", { name: copy.nav.loadingPage, exact: true });
  try {
    await destination.click();
    await progress.waitFor();
    assert.ok(await previous.isVisible(), "The current page stays mounted while the next route downloads");
    assert.equal(await destination.getAttribute("data-pending"), "true");
    assert.equal(await destination.getAttribute("aria-current"), null);
    assert.equal(await sectionNav.locator('a[href="#/network/geo"]').getAttribute("aria-current"), "page");
  } finally {
    releaseChunk();
  }
  await page.locator('[data-slot="dns-rule-step"]').first().waitFor();
  await progress.waitFor({ state: "hidden" });
  await previous.waitFor({ state: "hidden" });
  assert.equal(await destination.getAttribute("data-pending"), null);
  assert.equal(await destination.getAttribute("aria-current"), "page");
  await page.context().unroute(pattern);
}
