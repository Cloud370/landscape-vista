/* global document, window */
import assert from "node:assert/strict";
import fs from "node:fs";
import { capturePage } from "./browser.mjs";
import { assertZeroHoverDisplacement, inspectPageInvariants } from "./invariants.mjs";

async function checkSettingsFrame(page, route) {
  const frame = await page.locator('main [data-slot="section-page-content"]').evaluate((shell) => {
    const rem = parseFloat(window.getComputedStyle(document.documentElement).fontSize);
    const style = window.getComputedStyle(shell);
    const form = shell.querySelector('[data-slot="general-config-form"]');
    const rail = shell.querySelector('[data-slot="general-section-nav"]');
    const horizontalIndex = shell.querySelector('[data-slot="general-section-nav-mobile"]');
    const tocItems = [...shell.querySelectorAll('[data-slot="general-section-nav"] button, [data-slot="general-section-nav-mobile"] button')]
      .filter((button) => button.checkVisibility())
      .map((button) => ({
        label: button.innerText,
        scrollHeight: button.scrollHeight,
        lineHeight: parseFloat(window.getComputedStyle(button).lineHeight),
        horizontalOverflow: button.scrollWidth - button.clientWidth,
      }));
    return {
      readingWidth: parseFloat(style.maxWidth),
      expectedWidth: 61 * rem,
      contentWidth: shell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      formWidth: form?.getBoundingClientRect().width,
      railWidth: rail?.getBoundingClientRect().width,
      railRight: rail?.getBoundingClientRect().right,
      formLeft: form?.getBoundingClientRect().left,
      horizontalIndexWidth: horizontalIndex?.getBoundingClientRect().width,
      shouldDock: !!form && window.matchMedia("(min-width: 80rem)").matches
        && shell.parentElement.parentElement.clientWidth >= 75 * rem,
      tocItems,
    };
  });
  assert.equal(frame.readingWidth, frame.expectedWidth, `${route} settings frame width`);
  if (route === "/system/general") {
    assert.ok(Math.abs(frame.formWidth - frame.contentWidth) <= 1, "General form retains the shared reading width");
    assert.equal(frame.railWidth > 0, frame.shouldDock, "General index should dock when the form and rail fit");
    if (frame.railWidth > 0) {
      assert.ok(frame.railRight <= frame.formLeft, "General index must be outside the form");
      assert.equal(frame.horizontalIndexWidth, 0);
    } else {
      assert.ok(frame.horizontalIndexWidth > 0, "General index should be available at narrow widths");
    }
    for (const item of frame.tocItems) {
      assert.ok(item.scrollHeight <= item.lineHeight * 1.6, `Wrapped General index item "${item.label}"`);
      assert.ok(item.horizontalOverflow <= 1, `Clipped General index item "${item.label}"`);
    }
  }

  const fields = await page.locator([
    'main [data-slot="form-field"] [data-slot="input-group"]',
    'main [data-slot="form-field"] [data-slot="select-menu"] > button',
    'main [data-slot="general-config-form"] [data-slot="segmented-control"]',
    'main [data-slot="appearance-basics"] [data-slot="segmented-control"]',
    'main [data-slot="appearance-custom-colors"] [data-slot="segmented-control"]',
  ].join(", ")).evaluateAll((elements) => {
    const expected = parseFloat(window.getComputedStyle(document.documentElement).fontSize) *
      (window.matchMedia("(min-width: 48rem)").matches ? 2.25 : 2.5);
    return elements.filter((el) => el.checkVisibility()).map((el) => ({
      label: el.getAttribute("aria-label") ?? el.closest("[data-slot=form-field]")?.querySelector("label")?.textContent,
      height: el.getBoundingClientRect().height,
      expected,
    }));
  });
  for (const { height, expected, label } of fields) {
    assert.equal(height, expected, `${route} control height for "${label}"`);
  }
}

export async function checkMaintenancePage(page, route, viewport, locale) {
  if (route === "/") {
    const topology = page.locator('[data-slot="topology-strip"]');
    await topology.waitFor();
    const limit = viewport.width < 768 ? 2 : 4;
    assert.ok(await topology.locator('[data-slot="topology-wan-link"]').count() <= limit);
    assert.ok(await topology.locator('[data-slot="topology-lan-port"]').count() <= limit);
    const tracks = topology.locator('[data-slot="topology-tracks"]');
    if (await tracks.count()) {
      const { height } = await tracks.boundingBox();
      assert.ok(height <= 240, `Overview topology tracks are ${height}px high`);
    }
    const card = await topology.boundingBox();
    assert.ok(card.height <= 480, `Overview topology card is ${card.height}px high`);
    await capturePage(page, viewport, locale, "overview");
  } else if (route === "/system/general") {
    await page.locator('[data-slot="config-time"] [data-slot="time-sync-status"]').waitFor();
    await page.locator('[data-slot="config-lan-hostname"] #lan-hostname-suffix').waitFor();
    await page.locator('[data-slot="config-dns-cache"] #dns-cache-capacity').waitFor();
    await page.locator('[data-slot="config-dns-cache"] #dns-cache-ttl').waitFor();
    await page.locator('[data-slot="config-self-monitor"]').waitFor();
    await page.locator('[data-slot="config-gateway"]').waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /\b(?:mem_track|metric_persistent|gateway)\b/);
    await capturePage(page, viewport, locale, "system-general");
  } else if (route === "/system/appearance") {
    await page.locator('[data-slot="appearance-preview"]').waitFor();
    await page.locator('[data-slot="appearance-presets"] [data-palette="vista"]').waitFor();
    await capturePage(page, viewport, locale, "system-appearance");
  } else if (route === "/system/security") {
    await page.locator('[data-slot="current-session"]').filter({ hasText: "root" }).waitFor();
    const form = page.locator('[data-slot="password-change"] form');
    assert.equal(await form.locator('input[type="password"]').count(), 3);
    assert.equal(await form.locator('[data-slot="password-toggle"]').count(), 3);
    await capturePage(page, viewport, locale, "system-security");
  } else if (route === "/system/backup") {
    await page.locator('[data-action="export-config"]').waitFor();
    assert.equal(await page.locator('[data-slot="config-restore"] input[type="file"]').getAttribute("accept"), ".toml");
    assert.equal(await page.locator('[data-action="stage-config"]').isDisabled(), true);
  } else if (route === "/system/about") {
    const info = page.locator('[data-slot="router-info"]');
    await info.locator('[data-slot="router-version"]').filter({ hasText: "v0.29.2" }).waitFor();
    const modules = page.locator('[data-slot="router-modules"]');
    await modules.locator("dd").first().waitFor();
    assert.doesNotMatch(await modules.innerText(), /\b(?:mem_track|metric_persistent|gateway|container)\b/);
    assert.equal(await page.locator('a[href="/api/docs"]').count(), 1);
    await assertZeroHoverDisplacement(page, info.locator('[data-slot="card-header"] button'), [
      '[data-slot="router-info"]', '[data-slot="router-modules"]',
    ]);
    await capturePage(page, viewport, locale, "system-about");
  } else if (route === "/insights/memory") {
    await page.locator('[data-slot="memory-snapshot"] time[datetime]').waitFor();
    const bars = page.locator('[data-slot="memory-modules"] li [aria-hidden="true"] > span[style]');
    const shares = await bars.evaluateAll((items) => items.map((item) => parseFloat(item.style.width)));
    assert.ok(shares.length > 1 && shares[0] > 0);
    assert.deepEqual(shares, [...shares].sort((a, b) => b - a));
    assert.doesNotMatch(await page.locator("main").innerText(), /mem_track|metric_persistent|memory\.modules\./);
    await capturePage(page, viewport, locale, "insights-memory");
  }
  if (route.startsWith("/system/")) await checkSettingsFrame(page, route);
}

async function checkOverviewLinks(page, baseUrl, copy) {
  const topology = page.locator('[data-slot="topology-strip"]');
  const lan = topology.locator('[data-slot="topology-lan-port"]').first();
  const wan = topology.locator('[data-slot="topology-wan-link"]').first();
  const readRoute = () => new URL(page.url()).hash.slice(1);
  const drawer = page.getByRole("dialog");

  await page.goto(`${baseUrl}/#/`);
  await lan.waitFor();
  const iface = await lan.getAttribute("data-iface-name");
  await lan.click();
  const lanDetail = page.getByRole("dialog", { name: iface, exact: true });
  await lanDetail.waitFor();
  assert.equal(readRoute(), "/");
  await page.keyboard.press("Escape");
  await lanDetail.waitFor({ state: "hidden" });
  assert.equal(readRoute(), "/");
  await lan.click();
  await lanDetail.getByRole("link", { name: copy.overview.topology.openTopology }).click();
  await page.waitForURL("**/#/network/topology?iface=*");
  assert.equal(readRoute(), `/network/topology?${new URLSearchParams({ iface })}`);
  await page.locator('[data-slot="topology-workbench"]').waitFor();

  await page.goto(`${baseUrl}/#/`);
  await wan.waitFor();
  const wanId = await wan.getAttribute("data-wan-id");
  await wan.click();
  await drawer.getByRole("button", { name: copy.overview.wanDrawer.manageInNetwork }).click();
  await page.waitForURL("**/#/network/topology?wan=*");
  assert.equal(readRoute(), `/network/topology?${new URLSearchParams({ wan: wanId })}`);
  await page.locator('[data-slot="topology-workbench"]').waitFor();

  await page.goto(`${baseUrl}/#/`);
  await page.locator('[data-slot="overview-top-devices"]').getByRole("button", { name: /Living Room TV/ }).click();
  await drawer.getByRole("button", { name: copy.overview.deviceDrawer.openInDevices }).click();
  await page.waitForURL("**/#/devices?device=dev-tv");
  await drawer.getByRole("heading", { name: /Living Room TV/ }).waitFor();
}

export async function checkBackupFlow(page, baseUrl, viewport, locale, copy) {
  await page.goto(`${baseUrl}/#/system/backup`);
  const restore = page.locator('[data-slot="config-restore"]');
  const write = restore.locator('[data-action="stage-config"]');
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.locator('[data-action="export-config"]').click(),
  ]);
  const name = download.suggestedFilename();
  assert.equal(name, "landscape_init_v0.29.2.toml");
  const buffer = fs.readFileSync(await download.path());
  assert.match(buffer.toString(), /vista_demo_backup = true/);
  await page.locator('[data-slot="last-export"]').filter({ hasText: name }).waitFor();
  const calls = [];
  const observe = (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/system/config/import") calls.push(url.searchParams.get("upload_only"));
  };
  page.on("request", observe);
  const select = async (name, buffer, stage) => {
    await restore.locator("input").setInputFiles({ name, buffer, mimeType: "application/toml" });
    await page.locator(`[data-slot="config-restore"][data-stage="${stage}"]`).waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  };
  await select(name, buffer, "validated");
  assert.ok((await restore.innerText()).includes(name));
  await capturePage(page, viewport, locale, "system-backup");
  const dialog = page.locator('[data-slot="dialog"]');
  await write.click();
  await dialog.filter({ hasText: copy.backup.confirmDescription }).waitFor();
  assert.ok((await dialog.innerText()).includes(name));
  await dialog.getByRole("button", { name: copy.forms.cancel }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(calls, ["true"]);

  // A different selection invalidates the previous approval, even when validation fails.
  await select("old.toml", Buffer.from('version = "0.28.0"'), "failed");
  assert.equal(await restore.getByRole("alert").innerText(), copy.backup.mismatch);
  assert.equal(await write.isDisabled(), true);
  await select("a".repeat(120) + ".toml", buffer, "validated");
  await write.click();
  await dialog.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await dialog.getByRole("button", { name: copy.backup.confirm }).click();
  await page.locator('[data-slot="config-restore"][data-stage="staged"]').waitFor();
  assert.deepEqual(calls, ["true", "true", "true", "false"]);
  page.off("request", observe);
}

export async function checkPasswordFlow(page, baseUrl, copy) {
  const form = page.locator('[data-slot="password-change"] form');
  const endpoint = `${baseUrl}/api/v1/system/config/edit/auth`;
  let writes = 0;
  const observe = (request) => { if (request.url() === endpoint) writes++; };
  page.on("request", observe);
  await page.goto(`${baseUrl}/#/system/security`);
  await page.locator('[data-action="sign-out"]').click();
  await page.locator('[data-slot="dialog"]').waitFor();
  await page.keyboard.press("Escape");
  const submit = async (next, confirm) => {
    await form.locator("#current_password").fill("root");
    await form.locator("#new_password").fill(next);
    await form.locator("#confirm_password").fill(confirm);
    await form.locator('[data-slot="password-toggle"]').first().click();
    await form.locator('button[type="submit"]').click();
    assert.deepEqual(await form.locator("input").evaluateAll((fields) =>
      fields.map((field) => !field.value && field.type === "password")), [true, true, true]);
  };
  const sample = "VistaFixture7";
  await submit("short", "short");
  await form.getByRole("alert").filter({ hasText: copy.security.weak }).waitFor();
  await submit(sample, "different");
  await form.getByRole("alert").filter({ hasText: copy.security.mismatch }).waitFor();
  assert.equal(writes, 0);
  await page.goto(`${baseUrl}/#/system/security?mockPassword=managed`);
  await submit(sample, sample);
  await form.getByRole("alert").filter({ hasText: copy.security.managed }).waitFor();
  await page.goto(`${baseUrl}/#/system/security`);
  await submit(sample, sample);
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();
  assert.equal(writes, 2);
  page.off("request", observe);
}

export async function checkConfigWrites(page, baseUrl) {
  await page.goto(`${baseUrl}/#/system/general`);
  const timeCard = page.locator('[data-slot="config-time"]');
  const lanCard = page.locator('[data-slot="config-lan-hostname"]');
  const lanInput = lanCard.locator("#lan-hostname-suffix");
  const dnsCacheCard = page.locator('[data-slot="config-dns-cache"]');
  const connectCard = page.locator('[data-slot="config-connect-metric"]');
  await timeCard.locator('[data-slot="time-sync-status"]').waitFor();

  // Trigger Sync Now & verify bounded polling refreshes status cleanly
  const [syncResponse] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/v1/system/time/sync_now") && res.status() === 200),
    timeCard.locator('[data-action="sync-time-now"]').click(),
  ]);
  assert.equal(syncResponse.status(), 200);
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();

  // NTP servers textarea keeps newlines while typing instead of collapsing lines
  const serversBox = timeCard.locator("#time-servers");
  const initialServers = await serversBox.inputValue();
  await serversBox.focus();
  await serversBox.press("End");
  await serversBox.press("Enter");
  await serversBox.type("ntp2.example.org");
  assert.ok((await serversBox.inputValue()).includes("\nntp2.example.org\n"));
  await timeCard.locator('[data-action="reset-section"]').click();
  assert.equal(await serversBox.inputValue(), initialServers);

  // Independent dirty tracking + Reset
  const originalSuffix = await lanInput.inputValue();
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), true);
  assert.equal(await dnsCacheCard.locator('[data-action="save-section"]').isDisabled(), true);
  await lanInput.fill("office.lan");
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), false);
  assert.equal(await dnsCacheCard.locator('[data-action="save-section"]').isDisabled(), true);
  await lanCard.locator('[data-action="reset-section"]').click();
  assert.equal(await lanInput.inputValue(), originalSuffix);
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), true);

  // Client-side validation blocks invalid DNS cache write without hitting network; back-to-back saves stay hash-synced
  let cacheWrites = 0;
  const watchCache = (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/v1/system/config/edit/dns/cache")) cacheWrites++;
  };
  page.on("request", watchCache);
  const ttlInput = dnsCacheCard.locator("#dns-cache-ttl");
  await ttlInput.fill("-5");
  await dnsCacheCard.locator('[data-action="save-section"]').click();
  await dnsCacheCard.getByRole("alert").waitFor();
  assert.equal(cacheWrites, 0);
  await ttlInput.fill("720");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    dnsCacheCard.locator('[data-action="save-section"]').click(),
  ]);
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();
  assert.equal(await ttlInput.inputValue(), "720");
  await ttlInput.fill("780");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    dnsCacheCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(cacheWrites, 2);
  page.off("request", watchCache);

  // Auto-reveal collapsed Advanced fields when an advanced field fails validation
  const advToggle = connectCard.locator('[data-slot="advanced-disclosure-trigger"]');
  await advToggle.click();
  await connectCard.locator("#connect-cleanup-budget").fill("90");
  await advToggle.click();
  assert.equal(await advToggle.getAttribute("aria-expanded"), "false");
  await connectCard.locator('[data-action="save-section"]').click();
  assert.equal(await advToggle.getAttribute("aria-expanded"), "true");
  await connectCard.locator("#connect-cleanup-budget-error").waitFor();
  await connectCard.locator('[data-action="reset-section"]').click();
  await advToggle.click();
}

async function checkSectionNavigation(page, baseUrl) {
  await page.goto(`${baseUrl}/#/system/general`);
  await page.locator("#lan-hostname-suffix").waitFor();
  const nav = page.locator('[data-slot="section-subnav"]');
  const original = await nav.elementHandle();
  await page.evaluate(() => window.scrollTo(0, 450));
  await page.waitForFunction(() => window.scrollY > 0);
  const savedY = await page.evaluate(() => window.scrollY);
  const offset = await nav.evaluate((node) => {
    const shell = node.closest('[data-slot="section-subnav-sticky"]');
    return Math.abs(shell.getBoundingClientRect().top - parseFloat(window.getComputedStyle(shell).top));
  });
  assert.ok(offset < 1);
  await nav.locator('[href="#/system/appearance"]').evaluate((link) => link.focus({ preventScroll: true }));
  assert.equal(await page.evaluate(() => window.scrollY), savedY);
  await page.keyboard.press("Enter");
  await page.locator('[data-slot="appearance-basics"]').waitFor();
  assert.equal(await nav.evaluate((node, previous) => node === previous, original), true);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.goBack();
  await page.locator('[data-slot="config-time"]').waitFor();
  await page.waitForFunction((y) => window.scrollY === y, savedY);
  await page.goForward();
  await page.locator('[data-slot="appearance-basics"]').waitFor();
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.goBack();
  await page.locator('[data-slot="config-time"]').waitFor();
  await page.waitForFunction((y) => window.scrollY === y, savedY);
  await page.evaluate(() => { window.location.hash = "#/system/general?layout=sticky"; });
  await page.waitForURL("**/#/system/general?layout=sticky");
  assert.equal(await page.evaluate(() => window.scrollY), savedY);

  const network = page.locator('a[href="#/network/topology"]:visible').first();
  await network.click();
  await page.locator('[data-slot="logical-topology-canvas"]').waitFor();
  assert.equal(new URL(page.url()).hash, "#/network/topology");
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await original.dispose();
}

export async function checkSystemPagesFlow(page, baseUrl, viewport, copy) {
  const timeCard = page.locator('[data-slot="config-time"]');
  const lanCard = page.locator('[data-slot="config-lan-hostname"]');
  const lanInput = lanCard.locator("#lan-hostname-suffix");
  const connectCard = page.locator('[data-slot="config-connect-metric"]');

  // Omitted minimal router configs: honest placeholders, preserved omitted backend & lan enable=true, disabled sync
  const minimalBodies = {};
  const captureMinimal = (req) => {
    if (req.method() !== "POST") return;
    if (req.url().endsWith("/config/edit/metric/connect")) minimalBodies.connect = req.postDataJSON();
    if (req.url().endsWith("/config/edit/lan_hostname")) minimalBodies.lan = req.postDataJSON();
  };
  page.on("request", captureMinimal);
  await page.goto(`${baseUrl}/?mockMinimalConfig=1#/system/general`);
  await timeCard.locator('[data-slot="time-sync-status"]').waitFor();
  await lanInput.waitFor();
  await connectCard.locator("#connect-retention-1d").waitFor();
  assert.equal(await timeCard.locator('[data-action="sync-time-now"]').isDisabled(), true);
  assert.equal(await timeCard.locator('[data-slot="time-sync-action"]').count(), 0);
  assert.equal(await lanCard.locator("#lan-hostname-enable").getAttribute("aria-checked"), "true");
  assert.match((await lanInput.getAttribute("placeholder")) ?? "", /lan/);
  assert.equal(
    await connectCard.getByRole("radio", { name: copy.general.metrics.backendSqlite, exact: true }).getAttribute("aria-checked"),
    "true",
  );
  await connectCard.locator("#connect-retention-1d").fill("45");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/config/edit/metric/connect") && res.status() === 200),
    connectCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal("backend" in (minimalBodies.connect?.config?.store ?? {}), false);
  await lanInput.fill("lab.arpa");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/config/edit/lan_hostname") && res.status() === 200),
    lanCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(minimalBodies.lan?.new_lan_hostname?.enable, undefined);
  assert.equal(minimalBodies.lan?.new_lan_hostname?.lan_suffix, "lab.arpa");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  page.off("request", captureMinimal);

  // HTTP 409 config.conflict: never auto-retries; shows inline conflict + explicit Reload
  let lanWrites = 0;
  const watchLan = (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/v1/system/config/edit/lan_hostname")) lanWrites++;
  };
  page.on("request", watchLan);
  await page.goto(`${baseUrl}/#/system/general?mockConfigConflict=lan_hostname`);
  await lanInput.waitFor();
  await lanInput.fill("conflict.lan");
  const [conflictResp] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/v1/system/config/edit/lan_hostname") && res.status() === 409),
    lanCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(conflictResp.status(), 409);
  await lanCard.locator('[data-slot="config-conflict"]').waitFor();
  assert.equal(lanWrites, 1);
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), true);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/lan_hostname")),
    lanCard.locator('[data-action="reload-config"]').click(),
  ]);
  await lanCard.locator('[data-slot="config-conflict"]').waitFor({ state: "hidden" });
  await lanInput.fill("resolved.lan");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/api/v1/system/config/edit/lan_hostname") && res.status() === 200),
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/lan_hostname") && res.status() === 200),
    lanCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(lanWrites, 2);
  page.off("request", watchLan);

  // Capability gating: absent mem_track / gateway / metric_persistent hides optional cards & avoids probing them
  const forbiddenProbes = [];
  const watchOptional = (req) => {
    if (
      page.url().includes("mockMemory=absent")
      && (req.url().endsWith("/config/edit/self_monitor") || req.url().endsWith("/config/edit/gateway"))
    ) {
      forbiddenProbes.push(req.url());
    }
  };
  page.on("request", watchOptional);
  await page.goto(`${baseUrl}/?mockMemory=absent&mockGateway=absent&mockPersistent=absent#/system/general`);
  await page.locator('[data-slot="config-connect-metric"]').filter({ hasText: copy.general.metrics.persistentUnavailable }).waitFor();
  assert.equal(await page.locator('[data-slot="config-self-monitor"]').count(), 0);
  assert.equal(await page.locator('[data-slot="config-gateway"]').count(), 0);
  assert.deepEqual(forbiddenProbes, []);
  assert.doesNotMatch(await page.locator("main").innerText(), /\b(?:mem_track|metric_persistent|gateway)\b/);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  page.off("request", watchOptional);

  // Appearance: palette, mode, custom color, sliders and reset.
  await page.goto(`${baseUrl}/#/system/appearance`);
  await page.locator('[data-slot="appearance-preview"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  await page.locator('[data-slot="appearance-presets"] [data-palette="pine"]').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.vistaPalette), "pine");

  await page.locator('[data-slot="appearance-basics"]').getByRole("radio", { name: copy.appearance.dark, exact: true }).click();
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), true);

  const accentHexInput = page.locator('[data-slot="appearance-custom-colors"] [data-color-role="accent"] input:not([type="color"])');
  await accentHexInput.fill("#2288ee");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--palette-accent")), "#2288ee");

  const contrast = page.locator('[data-slot="appearance-effects"] [data-setting="contrast"]');
  const opacity = page.locator('[data-slot="appearance-effects"] [data-setting="opacity"]');
  await contrast.press("End");
  await opacity.press("Home");
  assert.deepEqual(await page.evaluate(() => [
    document.documentElement.style.getPropertyValue("--vista-contrast"),
    document.documentElement.style.getPropertyValue("--vista-glass-opacity"),
  ]), ["200%", "40%"]);

  await accentHexInput.fill("invalid");
  await accentHexInput.blur();
  assert.equal(await accentHexInput.getAttribute("aria-invalid"), "true");
  await page.locator('[data-action="reset-appearance"]').click();
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();
  assert.equal(await accentHexInput.getAttribute("aria-invalid"), null);
  assert.match(await accentHexInput.inputValue(), /^#[\da-f]{6}$/i);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.vistaPalette), "vista");
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), false);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  if (viewport.width === 390 || viewport.width === 1366) {
    await checkSectionNavigation(page, baseUrl);
    await checkOverviewLinks(page, baseUrl, copy);
  }
}

export async function checkLoginFlow(page, baseUrl, viewportWidth, checkThrottle) {
  const isMobile = viewportWidth < 768;
  const target = "/network/flows?filter=work%20devices&tab=2";
  await page.goto(`${baseUrl}/#${target}`);

  async function openSignOutDialog() {
    if (isMobile) {
      await page.locator('button[popovertarget="vista-appearance"]:visible').first().click();
      await page.locator('#vista-appearance [data-slot="account"]').click();
    } else {
      await page.locator('aside [data-slot="account"]').click();
    }
  }

  await openSignOutDialog();
  const dialog = page.locator('[data-slot="dialog"]');
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await openSignOutDialog();
  await dialog.getByRole("button").last().click();
  await page.locator('[data-slot="form-notice"]').waitFor();
  await page.reload();
  await page.goto(`${baseUrl}/#${target}`);
  await page.locator('input[autocomplete="username"]').waitFor();
  assert.equal(new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("returnTo"), target);

  const password = page.locator('input[autocomplete="current-password"]');
  const toggle = page.locator('[data-slot="password-toggle"]');
  await toggle.click();
  assert.equal(await password.getAttribute("type"), "text");
  await toggle.click();
  assert.equal(await password.getAttribute("type"), "password");

  async function submit(status) {
    const [response] = await Promise.all([
      page.waitForResponse((response) => response.url() === `${baseUrl}/api/auth/login`),
      password.press("Enter"),
    ]);
    assert.equal(response.fromServiceWorker(), true);
    assert.equal(response.status(), status);
    assert.equal(await response.request().headerValue("authorization"), null);
  }

  const fill = page.locator('[data-slot="demo-fill"]');
  await fill.click();
  await password.fill("incorrect");
  await submit(401);
  await page.getByRole("alert").waitFor();
  await fill.click();
  await submit(200);
  await page.locator(isMobile ? 'button[popovertarget="vista-appearance"]:visible' : 'aside [data-slot="account"]').first().waitFor();
  await page.locator('[data-slot="toast"]').waitFor();
  assert.equal(new URL(page.url()).hash, `#${target}`);

  if (checkThrottle) {
    // Direct login previews stay interactive even with an active demo session.
    // Matches Landscape's rate limiter: failures 1-5 return 401 and arm lockout; 6th returns 429.
    await page.goto(`${baseUrl}/#/login`);
    await fill.click();
    await password.fill("incorrect");
    for (const status of [401, 401, 401, 401, 401, 429]) {
      await submit(status);
      await page.getByRole("alert").waitFor();
    }
    await page.goto(`${baseUrl}/#/`);
    await page.locator(isMobile ? 'button[popovertarget="vista-appearance"]:visible' : 'aside [data-slot="account"]').first().waitFor();
  }
}

export async function checkCompatibility(page, baseUrl, viewport) {
  const banner = page.locator('[data-slot="compatibility-banner"]');
  const dialog = page.locator('[data-slot="dialog"]');
  const about = page.locator('[data-slot="router-info"]');
  const mobile = viewport.width < 768;
  const pill = page.locator(`${mobile ? "#vista-appearance" : "aside"} [data-slot="version-pill"]`);
  const dismiss = '[data-action="dismiss-version"]';
  const details = '[data-action="version-details"]';

  // Wait for the actual version, so an unfinished probe cannot pass a silence check.
  await page.goto(`${baseUrl}/#/system/about`);
  await about.locator('[data-slot="router-version"]').filter({ hasText: "v0.29.2" }).waitFor();
  assert.equal(await about.getAttribute("data-status"), "supported");
  assert.equal(await banner.count(), 0);
  assert.equal(await pill.count(), 0);
  assert.equal(await page.locator('a[href="/api/docs"]').count(), 1);

  await page.goto(`${baseUrl}/#/?routerVersion=0.26.3`);
  await banner.filter({ hasText: "v0.26.3" }).waitFor();
  assert.equal(await banner.getAttribute("data-status"), "outdated");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  // Banner geometry is checked everywhere. Dismissal and reopening have three
  // distinct entry points: mobile menu, sidebar rail and expanded sidebar.
  if (viewport.width > 1366) return;
  await banner.locator(details).click();
  await dialog.waitFor();
  const text = await dialog.innerText();
  for (const value of ["v0.26.3", "vista-edge", "v0.29.0"]) assert.ok(text.includes(value), value);
  assert.equal(await dialog.locator('a[target="_blank"][rel~="noopener"][rel~="noreferrer"]').count(), 2);
  await dialog.locator(dismiss).click();
  await banner.waitFor({ state: "hidden" });
  await page.reload();
  if (mobile) await page.locator('button[popovertarget="vista-appearance"]:visible').first().click();
  await pill.filter({ hasText: "v0.26.3" }).waitFor();
  assert.equal(await banner.count(), 0);
  await pill.click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /v0\.26\.3/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Link destinations and version comparisons are independent of the shell.
  if (viewport.width !== 1366) return;
  await page.goto(`${baseUrl}/#/?routerVersion=0.27.0`);
  await banner.filter({ hasText: "v0.27.0" }).waitFor();
  await banner.locator(dismiss).click();
  await banner.waitFor({ state: "hidden" });
  await page.goto(`${baseUrl}/#/?routerVersion=0.30.0`);
  await banner.filter({ hasText: "v0.30.0" }).waitFor();
  assert.equal(await banner.getAttribute("data-status"), "newer");
  await banner.locator(details).click();
  await dialog.waitFor();
  const newerLinks = await dialog
    .locator('a[target="_blank"][rel~="noopener"][rel~="noreferrer"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
  assert.equal(newerLinks.length, 2);
  assert.ok(newerLinks.some((href) => href.includes("landscape-vista")));
  assert.ok(newerLinks.some((href) => href.includes("/releases")));
  assert.ok(!newerLinks.some((href) => href.includes("manual-deployment")));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  await page.goto(`${baseUrl}/?routerVersion=0.28.9#/system/about`);
  await about.locator(details).click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /v0\.28\.9/);
  await page.keyboard.press("Escape");
  await page.goto(`${baseUrl}/#/system/about?routerVersion=dev`);
  await about.locator('[data-slot="router-version"]').filter({ hasText: "dev" }).waitFor();
  assert.equal(await about.getAttribute("data-status"), "unknown");
  assert.equal(await banner.count(), 0);
  assert.equal(await pill.count(), 0);
}
