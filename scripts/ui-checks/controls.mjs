/* global document, getComputedStyle */
import assert from "node:assert/strict";
import { createServer } from "vite";

async function expectFocus(locator) {
  await locator.and(locator.page().locator(":focus")).waitFor();
}

async function checkControlInteractions(page) {
  const opener = page.getByRole("button", { name: "Open controls" });
  const dialog = page.getByRole("dialog");
  const select = dialog.locator('[data-slot="select-menu"] > button');
  const search = dialog.getByRole("combobox");
  const options = dialog.getByRole("option");

  await opener.click();
  await select.click();
  await expectFocus(search);
  await search.press("ArrowDown");
  await expectFocus(options.first());
  await page.keyboard.press("ArrowUp");
  await expectFocus(search);
  await search.fill("no matching option");
  await search.press("Enter");
  assert.equal(await options.count(), 0);
  assert.equal(await dialog.locator("#submits").textContent(), "0");
  await expectFocus(search);

  await search.fill("Beta");
  for (const composition of [{ isComposing: true }, { keyCode: 229 }]) {
    await search.dispatchEvent("keydown", { key: "Enter", ...composition });
    await expectFocus(search);
    assert.equal(await dialog.locator("#selection").textContent(), "Alpha");
  }
  await search.press("Enter");
  await search.waitFor({ state: "hidden" });
  await expectFocus(select);
  assert.equal(await dialog.locator("#submits").textContent(), "0");
  assert.equal(await dialog.locator("#selection").textContent(), "Beta");

  await select.click();
  await expectFocus(search);
  await select.click();
  await search.waitFor({ state: "hidden" });
  await expectFocus(select);
  await select.press("ArrowDown");
  await expectFocus(search);
  await page.keyboard.press("Escape");
  await search.waitFor({ state: "hidden" });
  await expectFocus(select);

  const nestedAction = dialog.getByRole("button", { name: "Dialog row actions" });
  await nestedAction.click();
  await expectFocus(dialog.getByRole("menuitem", { name: "Edit" }));
  await page.keyboard.press("Escape");
  await dialog.getByRole("menu").waitFor({ state: "hidden" });
  await expectFocus(nestedAction);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await expectFocus(opener);

  const row = page.getByRole("button", { name: "Row actions", exact: true });
  const edit = page.getByRole("menuitem", { name: "Edit" });
  const remove = page.getByRole("menuitem", { name: "Delete" });
  await row.press("ArrowUp");
  await expectFocus(remove);
  await page.keyboard.press("/");
  await expectFocus(remove);
  await page.keyboard.press("Home");
  await expectFocus(edit);
  await page.keyboard.press("ArrowDown");
  await expectFocus(remove);
  await page.keyboard.press("ArrowDown");
  await expectFocus(edit);
  await page.keyboard.press("End");
  await expectFocus(remove);
  await page.keyboard.press("Space");
  await expectFocus(row);
  assert.equal(await page.locator("#action").textContent(), "delete");
  await row.press("ArrowDown");
  await expectFocus(edit);
  // Clicking a menu item outside its overflow-hidden ancestor verifies top-layer hit testing.
  await edit.click();
  assert.equal(await page.locator("#action").textContent(), "edit");

  const terminal = page.locator('[data-terminal-input="true"]');
  await terminal.press("/");
  await expectFocus(terminal);
  await opener.press("/");
  await expectFocus(page.getByRole("textbox", { name: "Search workspace" }));

  const chips = page.locator('[data-slot="chip-overflow"]');
  assert.deepEqual(await chips.locator("li").allTextContents(), ["First", "Selected"]);
  const chipToggle = chips.getByRole("button");
  await chipToggle.press("Enter");
  await expectFocus(chipToggle);
  assert.deepEqual(await chips.locator("li").allTextContents(), ["First", "Second", "Third", "Selected"]);
  await chipToggle.press("Space");
  assert.deepEqual(await chips.locator("li").allTextContents(), ["First", "Selected"]);

  const query = page.getByPlaceholder("Token search");
  await query.fill("flo");
  await query.press("ArrowDown");
  await query.press("Enter");
  assert.equal(await query.inputValue(), "flow:");
  await query.press("Enter");
  assert.equal(await query.inputValue(), "flow:42");
}

async function checkScrollingRowPopovers(page) {
  const scrollBody = page.locator("#scrolling-rows");
  const triggers = [
    scrollBody.getByRole("button", { name: "Scrolling row actions" }),
    scrollBody.locator('[data-slot="cell-overflow"]'),
  ];

  for (const trigger of triggers) {
    await scrollBody.evaluate((element) => { element.scrollTop = 0; });
    await trigger.click();
    const id = await trigger.getAttribute("popovertarget");
    const panel = page.locator(`[id="${id}"]:popover-open`);
    await panel.waitFor();
    const start = await trigger.boundingBox();
    await scrollBody.evaluate((element) => { element.scrollTop = 32; });
    await page.waitForFunction(({ id, y }) => {
      const popup = document.getElementById(id);
      const button = document.querySelector(`[popovertarget="${id}"]`);
      const menu = popup.getBoundingClientRect();
      const anchor = button.getBoundingClientRect();
      const gap = popup.dataset.side === "top" ? anchor.top - menu.bottom : menu.top - anchor.bottom;
      return popup.matches(":popover-open") && Math.abs(anchor.top - y + 32) < 1 && Math.abs(gap - 6) < 1;
    }, { id, y: start.y });

    await scrollBody.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await panel.waitFor({ state: "hidden" });
    await trigger.and(page.locator('[aria-expanded="false"]')).waitFor({ state: "attached" });
    assert.ok(await trigger.evaluate((button) =>
      button.getBoundingClientRect().bottom <= button.closest("#scrolling-rows").getBoundingClientRect().top));
  }
}

async function checkSheetPopover(page) {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.getByRole("button", { name: "Open sheet" }).click();
  const trigger = page.locator("#sheet-select");
  const panel = page.getByRole("dialog").locator('[data-control-popover]');
  const search = panel.getByRole("combobox");
  await trigger.click();
  await expectFocus(search);
  await panel.locator('[role="option"]').first().waitFor();
  await trigger.evaluate((element) => { element.closest(".overflow-y-auto").scrollTop = 0; });
  async function expectAnchoredAbove() {
    await page.waitForFunction(() => {
      const anchor = document.getElementById("sheet-select");
      const menu = document.getElementById(anchor.getAttribute("popovertarget"));
      const gap = anchor.getBoundingClientRect().top - menu.getBoundingClientRect().bottom;
      return menu.dataset.side === "top" && Math.abs(gap - 6) < 1;
    });
  }
  await expectAnchoredAbove();
  const originalHeight = (await panel.boundingBox()).height;
  await search.fill("Short");
  assert.equal(await panel.getByRole("option").count(), 3);
  await expectAnchoredAbove();
  assert.ok((await panel.boundingBox()).height < originalHeight);
  await trigger.evaluate((element) => {
    const scrollBody = element.closest(".overflow-y-auto");
    scrollBody.scrollTop = scrollBody.scrollHeight;
  });
  await panel.waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
}

async function checkContrast(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const violations = await page.evaluate(() => {
    const root = document.documentElement;
    const originalPalette = root.dataset.vistaPalette;
    const originallyDark = root.classList.contains("dark");
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const probe = document.createElement("span");
    document.body.append(probe);

    function luminance(cssColor) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const linear = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    }

    function cssVariable(name) {
      probe.className = "";
      probe.style.color = `var(--vista-${name})`;
      const color = getComputedStyle(probe).color;
      probe.style.color = "";
      return color;
    }

    const failures = [];
    const offSwitch = document.querySelector('[role="switch"][aria-checked="false"]');
    const surfaces = ["surface", "surface-subtle", "canvas", "sidebar"];
    const tones = ["healthy", "warn", "danger", "upload", "download", "latency", "cache", "udp", "dns-filter", "dns-block", "hint"];
    for (const isDark of [false, true]) {
      root.classList.toggle("dark", isDark);
      for (const palette of ["vista", "sea", "pine", "rose", "sand", "iris"]) {
        root.dataset.vistaPalette = palette;
        function check(foreground, background, minimum, label) {
          const a = luminance(foreground);
          const b = luminance(background);
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (ratio < minimum) {
            failures.push(`${isDark ? "Dark" : "Light"} ${palette} ${label} ${ratio.toFixed(2)} < ${minimum}`);
          }
        }

        const track = getComputedStyle(offSwitch).backgroundColor;
        for (const background of surfaces) {
          const color = cssVariable(background);
          for (const tone of tones) {
            probe.className = `text-${tone}`;
            check(getComputedStyle(probe).color, color, 4.5, `text-${tone} on ${background}`);
          }
          check(track, color, 3, `off switch on ${background}`);
        }
        for (const [foreground, background] of [["healthy", "healthy-soft"], ["warn", "warn-soft"], ["danger", "danger-soft"]]) {
          check(cssVariable(foreground), cssVariable(background), 4.5, `${foreground} on ${background}`);
        }
        check(cssVariable("on-accent"), cssVariable("accent"), 4.5, "accent button");
        probe.style.color = "color-mix(in srgb, var(--vista-accent) 90%, var(--vista-surface))";
        const hoverColor = getComputedStyle(probe).color;
        check(cssVariable("on-accent"), hoverColor, 4.5, "hovered accent button");
      }
    }
    root.classList.toggle("dark", originallyDark);
    if (originalPalette) root.dataset.vistaPalette = originalPalette;
    else delete root.dataset.vistaPalette;
    probe.remove();
    return failures;
  });
  assert.deepEqual(violations, []);
}

async function checkWorkbenchControls(page) {
  const bar = page.locator('[data-slot="workbench-bar"]');
  const sort = bar.locator('[data-action="open-live-sort"]');
  const panel = bar.locator('[data-slot="workbench-popover"]:popover-open');
  const scope = bar.getByRole("button", { name: /^Scope/ });
  for (const width of [390, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    const tabs = bar.locator('[data-slot="workbench-view-tabs"]');
    const tabBounds = await tabs.boundingBox();
    await scope.click();
    await bar.getByRole("combobox").fill("#11");
    assert.equal(await bar.getByRole("option").count(), 1);
    await bar.getByRole("combobox").press("Enter");
    assert.match(await scope.getAttribute("aria-label"), /scope 11$/);
    assert.deepEqual(await tabs.boundingBox(), tabBounds);
    await scope.click();
    await bar.getByRole("combobox").fill("#0");
    await bar.getByRole("combobox").press("Enter");

    for (const locale of ["en-US", "zh-CN"]) {
      await page.getByRole("button", { name: locale, exact: true }).click();
      await page.locator(`html[lang="${locale}"]`).waitFor();
      await sort.click();
      await panel.waitFor();
      const toggle = panel.getByRole("switch");
      const before = await toggle.getAttribute("aria-checked");
      await toggle.click();
      assert.notEqual(await toggle.getAttribute("aria-checked"), before);
      await panel.getByRole("button", { name: "Beta", exact: true }).click();
      assert.match(await sort.getAttribute("aria-label"), /Beta/);
      await panel.getByRole("button", { name: locale === "en-US" ? "Reorder now" : "立即重新排序", exact: true }).click();
      await panel.waitFor({ state: "hidden" });
      await sort.and(page.locator(":focus")).waitFor();
      assert.ok(await bar.evaluate((element) => element.scrollWidth <= element.clientWidth));

    }
  }
}

export async function checkSharedControls(browser) {
  const vite = await createServer({ mode: "test", server: { host: "127.0.0.1", port: 0, hmr: false } });
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    await vite.listen();
    const url = new URL("/__vista_test_controls__", vite.resolvedUrls.local[0]).href;
    await page.route(url, async (route) => {
      const html = await vite.transformIndexHtml("/__vista_test_controls__", `<!doctype html>
        <html lang="en"><head></head><body><div id="root"></div>
        <script type="module">import { mount } from "/tests/helpers/shared-controls-fixture.mjs"; mount();</script>
        </body></html>`);
      await route.fulfill({ contentType: "text/html", body: html });
    });
    await page.goto(url);
    await checkControlInteractions(page);
    await checkScrollingRowPopovers(page);
    await checkSheetPopover(page);
    await checkContrast(page);
    await checkWorkbenchControls(page);
  } finally {
    await page.close();
    await vite.close();
  }
}

export async function checkGuideDestinations(page, baseUrl) {
  const links = [
    ["/devices", "deviceIpSource"],
    ["/network/dns", "dnsRuleAction"],
    ["/network/dns", "dnsRedirects"],
    ["/insights/connections", "connectionHistory", "history"],
    ["/insights/connections", "ifaceIpStats", "iface"],
  ];
  for (const [route, guide, tab] of links) {
    await page.goto(`${baseUrl}/#${route}?guide=${guide}`);
    await page.locator(`[data-guide="${guide}"][aria-expanded="true"]`).waitFor();
    await page.keyboard.press("Escape");
    await page.waitForURL((url) => !url.hash.includes("guide="));
    if (tab) assert.equal(new URL(page.url()).hash, `#${route}?tab=${tab}`);
  }
  await page.goto(`${baseUrl}/#/services/containers`);
  await page.addStyleTag({ content: '[data-guide="routerHostPty"] { visibility: hidden !important; }' });
  await page.goto(`${baseUrl}/#/services/containers?guide=routerHostPty`);
  await page.locator('[data-guide="routerHostPty"]').waitFor({ state: "attached" });
  const main = page.locator("main");
  await main.evaluate((node) => node.setAttribute("aria-busy", "true"));
  await page.evaluate(() => new Promise((resolve) => globalThis.setTimeout(resolve, 4_200)));
  assert.match(new URL(page.url()).hash, /guide=routerHostPty/);
  await main.evaluate((node) => node.removeAttribute("aria-busy"));
  await page.waitForURL((url) => !url.hash.includes("guide="));
  const guide = page.locator('[data-guide="containerRuntimes"]');
  await guide.hover();
  await guide.and(page.locator('[aria-expanded="true"]')).waitFor();
}
