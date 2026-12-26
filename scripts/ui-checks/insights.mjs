import assert from "node:assert/strict";
import { VIEWPORTS, loadLocaleCopy } from "./browser.mjs";
import { inspectPageInvariants } from "./invariants.mjs";

export async function checkTrafficAttributionFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;
  await page.goto(`${baseUrl}/#/insights/traffic`);
  const table = page.locator('[data-slot="traffic-attribution-table"]');
  await table.waitFor();
  await table.locator('[data-slot="view-presets"]').waitFor();
  await table.locator('[data-slot="query-search"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Unified embedded workbench card + scope echo badge
  assert.equal(await table.getAttribute("data-variant"), "embedded");
  const expectedHistScope = copy.insights.traffic.table.scopeEcho
    .replace("{{window}}", copy.insights.traffic.windowLong["5m"])
    .replace("{{direction}}", copy.insights.traffic.directions.total);
  await table.locator('[data-slot="badge"]').filter({ hasText: expectedHistScope }).waitFor();

  // Historical long-tail row group renders and expands cleanly
  const longTailGroup = table.locator('[data-slot="row-group"] button').first();
  if (await longTailGroup.count()) {
    await longTailGroup.click();
    assert.equal(await longTailGroup.getAttribute("aria-expanded"), "true");
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  }

  // Search filtering + empty recovery button restores results cleanly
  const searchInput = table.locator('[data-slot="query-search"] input');
  await searchInput.fill("zzznomatch999");
  const emptyFiltered = table.locator('[data-slot="empty-result"][data-kind="filtered"]');
  await emptyFiltered.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await emptyFiltered.getByRole("button").first().click();
  await emptyFiltered.waitFor({ state: "hidden" });

  // Desktop: dual facet open/close (no infinite loop), sorting, and multi-flow row expansion + filter-only-flow lock release
  // Mobile: filter & sort drawer
  if (!isMobile) {
    const facets = table.locator('[data-slot="facet-popover"]');
    const facetCount = await facets.count();
    assert.ok(facetCount >= 2, `Expected >= 2 desktop facets on traffic table, got ${facetCount}`);
    await facets.nth(0).click();
    await facets.nth(1).click();
    await page.keyboard.press("Escape");
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);

    const firstSortBtn = table.locator('[data-slot="sort-header"] button').first();
    await firstSortBtn.click();
    const ariaSort = await table.locator('[data-slot="sort-header"]').first().getAttribute("aria-sort");
    assert.ok(ariaSort === "ascending" || ariaSort === "descending");

    // Pointer click on a table row must NOT activate keyboard focus chrome; keyboard j/ArrowDown does.
    const firstRow = table.locator('tbody tr[data-row-id]').first();
    await firstRow.locator("td").nth(2).click();
    assert.equal(await firstRow.getAttribute("data-focused"), null);
    await page.keyboard.press("ArrowDown");
    assert.equal(await table.locator('tbody tr[data-focused="true"]').count(), 1);
    await page.keyboard.press("Escape");
    assert.equal(await table.locator('tbody tr[data-focused="true"]').count(), 0);

    const clusterBtn = table.locator('[data-slot="flow-dot-cluster"]').first();
    if (await clusterBtn.count()) {
      await clusterBtn.click();
      assert.equal(await clusterBtn.getAttribute("aria-expanded"), "true");
      assert.deepEqual(await inspectPageInvariants(page, viewport), []);
      // Clicking "Filter only this flow" replaces route filter and collapses multi-flow device to single flow
      const filterOnlyBtn = table.locator(`button[aria-label="${copy.insights.traffic.table.filterOnlyFlow}"]`).first();
      await filterOnlyBtn.click({ force: true });
      await table.locator('[data-slot="active-filter-bar"]').waitFor();
      await table.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: copy.collection.clearAll }).click();
    }
  } else {
    await table.locator('[data-action="open-mobile-filters"]').click();
    const drawer = page.locator('[data-slot="drawer"]');
    await drawer.waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);

    // Select two flows so Exit facet keeps >= 2 exits under cross-projection, then select an Exit too.
    const routeGroup = drawer.locator('[data-facet-group="route"]');
    const exitGroup = drawer.locator('[data-facet-group="exit"]');
    const routeOpts = routeGroup.locator('button[aria-pressed]');
    const routeCount = await routeOpts.count();
    assert.ok(routeCount >= 2, `Expected >= 2 mobile Flow facet options, got ${routeCount}`);
    await routeOpts.nth(0).click();
    await routeOpts.nth(1).click();
    const exitOpts = exitGroup.locator('button[aria-pressed]');
    const exitCount = await exitOpts.count();
    assert.ok(exitCount >= 2, `Expected >= 2 mobile Exit facet options, got ${exitCount}`);
    await exitOpts.nth(0).click();
    assert.equal(await drawer.locator('[data-facet-group] button[aria-pressed="true"]').count(), 3);

    // One-click atomic clear must clear BOTH route and exit facets in a single commit.
    await drawer.getByRole("button", { name: copy.collection.mobileClearAll }).click();
    assert.equal(await drawer.locator('[data-facet-group] button[aria-pressed="true"]').count(), 0);
    await drawer.getByRole("button", { name: copy.collection.mobileDone }).click();
    await drawer.waitFor({ state: "hidden" });
    assert.equal(await table.locator('[data-slot="active-filter-bar"]').count(), 0);
    assert.ok(!page.url().includes("route=") && !page.url().includes("exit="));
  }

  // Switch to Live window -> LiveLock + silent group appear, scope badge updates to Live, and expanded lock releases
  const liveWindowBtn = page.getByRole("radio", { name: copy.insights.traffic.windows.live, exact: true });
  await liveWindowBtn.click();
  const expectedLiveScope = copy.insights.traffic.table.scopeEcho
    .replace("{{window}}", copy.insights.traffic.windows.live)
    .replace("{{direction}}", copy.insights.traffic.directions.total);
  await table.locator('[data-slot="badge"]').filter({ hasText: expectedLiveScope }).waitFor();
  const liveLock = table.locator('[data-slot="live-lock"]');
  await liveLock.waitFor();
  await liveLock.click();
  assert.equal(await liveLock.getAttribute("data-state"), "frozen");
  await liveLock.click();
  await page.mouse.move(0, 0);
  const silentGroup = table.locator('[data-slot="row-group"] button').first();
  if (await silentGroup.count()) {
    await silentGroup.click();
    assert.equal(await silentGroup.getAttribute("aria-expanded"), "true");
  }
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Same-page deep-link `?ip=192.0.2.30` -> Back navigation must restore cleanly without infinite REPLACE
  await page.goto(`${baseUrl}/#/insights/traffic`);
  await table.waitFor();
  await page.goto(`${baseUrl}/#/insights/traffic?ip=192.0.2.30`);
  const activeBar = table.locator('[data-slot="active-filter-bar"]');
  await activeBar.filter({ hasText: "192.0.2.30" }).waitFor();
  assert.ok((await table.innerText()).includes("Living Room TV"));
  await page.goBack();
  await activeBar.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#/insights/traffic");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Deep-link `?flow=102` resolves human-readable flow name ("HK Stream") in ActiveFilterBar
  await page.goto(`${baseUrl}/#/insights/traffic?flow=102`);
  await activeBar.filter({ hasText: "HK Stream" }).waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

export async function checkDevicesFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;
  await page.goto(`${baseUrl}/#/devices`);
  const workbench = page.locator('[data-slot="devices-workbench"]');
  await workbench.waitFor();
  await workbench.locator('[data-slot="view-presets"]').waitFor();
  await workbench.locator('[data-slot="query-search"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // ViewPresets filter strip with group divider: click Static IP, Unnamed, Name mismatch, then back to All
  const presets = workbench.locator('[data-slot="view-presets"]');
  assert.equal(await presets.locator('[data-slot="view-preset-divider"]').count(), 1);
  for (const label of [
    copy.devices.presets.static,
    copy.devices.presets.unnamed,
    copy.devices.presets.mismatch,
    copy.devices.presets.all,
  ]) {
    await presets.getByRole("tab", { name: new RegExp(`^${label}`) }).click();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  }

  // Tokenized search (`status:registered` must exclude unregistered hosts even in English) + empty recovery
  const searchInput = workbench.locator('[data-slot="query-search"] input');
  await searchInput.fill("status:registered");
  await searchInput.blur();
  const activeBar = workbench.locator('[data-slot="active-filter-bar"]');
  await activeBar.waitFor();
  assert.ok(!(await workbench.innerText()).includes("android-9f8e7d6c5b4a3210-pixel"));
  await activeBar.getByRole("button", { name: copy.collection.clearAll }).click();
  await activeBar.waitFor({ state: "hidden" });

  await searchInput.fill("source:static");
  await searchInput.blur();
  await activeBar.waitFor();
  await activeBar.getByRole("button", { name: copy.collection.clearAll }).click();
  await activeBar.waitFor({ state: "hidden" });

  await searchInput.fill("zzznomatch999");
  await searchInput.blur();
  const emptyFiltered = workbench.locator('[data-slot="empty-result"][data-kind="filtered"]');
  await emptyFiltered.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await emptyFiltered.getByRole("button").first().click();
  await emptyFiltered.waitFor({ state: "hidden" });

  // Desktop facets, sorting, LiveLock vs Mobile filter drawer
  if (!isMobile) {
    const facets = workbench.locator('[data-slot="facet-popover"]');
    assert.equal(await facets.count(), 3, "Expected Interface, IP Source, and Tags facets on power scenario");
    await facets.nth(0).click();
    await page.keyboard.press("Escape");

    // Verify onboarding scenario auto-hides Interface (<=1) and Tags (0) facets, leaving only IP Source
    const previewBar = page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first();
    await previewBar.getByRole("button", { name: copy.preview.onboarding, exact: true }).click();
    await workbench.locator('[data-slot="view-presets"]')
      .getByRole("tab", { name: new RegExp(`^${copy.devices.presets.all}\\s*3$`) })
      .waitFor();
    assert.equal(await facets.count(), 1, "Expected Tags (0) and Interface (<=1) facets auto-hidden on onboarding");
    await previewBar.getByRole("button", { name: copy.preview.power, exact: true }).click();
    await workbench.locator('[data-slot="facet-popover"]').nth(2).waitFor();

    const sortBtn = workbench.locator('[data-slot="sort-header"] button').first();
    await sortBtn.click();
    const ariaSort = await workbench.locator('[data-slot="sort-header"]').first().getAttribute("aria-sort");
    assert.ok(ariaSort === "ascending" || ariaSort === "descending");

    const liveLock = workbench.locator('[data-slot="live-lock"]');
    await liveLock.click();
    assert.equal(await liveLock.getAttribute("data-state"), "frozen");
    await liveLock.click();
  } else {
    await workbench.locator('[data-action="open-mobile-filters"]').click();
    const drawer = page.locator('[data-slot="drawer"]');
    await drawer.waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
    await drawer.getByRole("button", { name: copy.collection.mobileDone }).click();
    await drawer.waitFor({ state: "hidden" });
  }

  // Desktop CopyChip must NOT open the modal; clicking non-name cell on the row MUST open centered wide modal
  const dialog = page.locator('[data-slot="dialog"][data-size="wide"]');
  if (!isMobile) {
    const tvRow = workbench.locator('tbody tr[data-row-id="device:dev-tv"]');
    await tvRow.locator('[data-slot="copy-chip"]').first().click();
    assert.equal(await dialog.count(), 0);
    await tvRow.locator("td").nth(2).click();
  } else {
    await workbench.locator('[data-row-id="device:dev-tv"]').click();
  }
  await dialog.waitFor();
  await dialog.locator('[data-slot="presence-ribbon"]').waitFor();
  const dialogHeaderText = await dialog.innerText();
  assert.ok(!dialogHeaderText.includes(`${copy.status.online} · ${copy.status.online}`));
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Context deep links present
  assert.ok((await dialog.locator('a[href*="/insights/traffic?ip="]').count()) >= 1);
  assert.ok((await dialog.locator('a[href*="/insights/connections?src="]').count()) >= 1);

  // Pin current IP quick action fills static IPv4 & reveals renewal notice
  await dialog.locator('[data-action="pin-current-ip"]').click();
  await dialog.locator('[data-slot="pin-ip-notice"]').waitFor();
  assert.equal(await dialog.locator("#device-static-ipv4").inputValue(), "192.0.2.30");

  // Collapsible Advanced DHCP toggles open cleanly and rejects server-managed filter option 3 locally
  const advBtn = dialog.locator('[data-action="toggle-advanced-dhcp"]');
  assert.equal(await advBtn.getAttribute("aria-expanded"), "false");
  await advBtn.click();
  assert.equal(await advBtn.getAttribute("aria-expanded"), "true");
  await dialog.locator("#device-dhcp-filter-code").fill("3");
  await dialog.locator('[data-action="add-dhcp-filter"]').click();
  await dialog.locator('[data-slot="device-advanced-dhcp"] [data-slot="form-error"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Create a new tag inline inside the modal
  await dialog.locator('[data-action="add-device-tag"]').click();
  await dialog.locator('[data-slot="device-tags-field"] input').fill("Gaming");
  await dialog.locator('[data-action="submit-device-tag"]').click();
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();

  // Save device edits
  await dialog.locator('[data-action="save-device"]').click();
  await dialog.waitFor({ state: "hidden" });

  // Add a manual device via toolbar button, then delete it behind ConfirmDialog
  await workbench.locator('[data-action="add-device"]').click();
  await dialog.waitFor();
  await dialog.locator("#device-name").fill("Lab Switch");
  await dialog.locator("#device-mac").fill("02:cc:30:00:99:01");
  await dialog.locator('[data-action="save-device"]').click();
  await dialog.waitFor({ state: "hidden" });

  await searchInput.fill("Lab Switch");
  await searchInput.blur();
  const addedTrigger = isMobile
    ? workbench.locator('[data-slot="data-list"] button').filter({ hasText: "Lab Switch" }).first()
    : workbench.locator('tbody tr button').filter({ hasText: "Lab Switch" }).first();
  await addedTrigger.waitFor();
  await addedTrigger.click();
  await dialog.waitFor();
  await dialog.locator('[data-action="delete-device"]').click();
  const confirmDialog = page.locator('[data-slot="dialog"][data-size="compact"]');
  await confirmDialog.waitFor();
  await confirmDialog.getByRole("button", { name: copy.devices.modal.actions.deleteConfirmAction }).click();
  await dialog.waitFor({ state: "hidden" });
  await searchInput.fill("");
  await searchInput.blur();

  // Deep link `?ip=192.0.2.20` and `?device=dev-nas` (browser Back closes URL-opened modal cleanly)
  await page.goto(`${baseUrl}/#/devices?ip=192.0.2.20`);
  await activeBar.filter({ hasText: "192.0.2.20" }).waitFor();
  assert.ok((await workbench.innerText()).includes("Home NAS"));

  await page.goto(`${baseUrl}/#/devices`);
  await workbench.waitFor();
  await page.goto(`${baseUrl}/#/devices?device=dev-nas`);
  await dialog.waitFor();
  assert.ok((await dialog.innerText()).includes("Home NAS"));
  await page.goBack();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#/devices");

  // Closing a URL-opened modal via Escape also clears `?device=` in-place
  await page.goto(`${baseUrl}/#/devices?device=dev-nas`);
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(!page.url().includes("device="));

  await page.goto(`${baseUrl}/#/services/gateway`);
  await page.keyboard.press("Control+k");
  const command = page.getByRole("textbox", { name: copy.command.triggerLabel });
  await command.fill("Cold Backup Box");
  await page.getByRole("button", { name: /Cold Backup Box/ }).click();
  await dialog.waitFor();
  await dialog.getByText("Cold Backup Box", { exact: true }).first().waitFor();
  assert.equal(new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("device"), "device:dev-offline-backup");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

export async function checkInsightsFlows(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;

  // --- Page 1: /insights/connections ---
  await page.goto(`${baseUrl}/#/insights/connections`);
  const connWorkbench = page.locator('[data-slot="connections-workbench"]');
  await connWorkbench.waitFor();
  const liveView = connWorkbench.locator('[data-slot="connections-live-view"]');
  await liveView.waitFor();
  await connWorkbench.locator('[data-slot="connections-global-strip"]').waitFor();

  // Critical UX: Live Connections MUST start order-frozen by default (`LiveLock` engaged).
  const liveLock = liveView.locator('[data-slot="live-lock"]');
  await liveLock.waitFor();
  const initialLockState = await liveLock.getAttribute("data-state");
  assert.ok(
    initialLockState === "frozen" || initialLockState === "pending",
    `Expected Live Connections LiveLock to start frozen/pending, got "${initialLockState}"`,
  );
  assert.equal(await liveLock.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // LoadMoreBar slices 620 power-scenario rows cleanly; clicking row opens centered wide ModalDialog.
  await liveView.locator('[data-slot="load-more-bar"]').waitFor();
  if (!isMobile) {
    await liveView.locator('tbody tr[data-row-id]').first().locator("td").nth(5).click();
  } else {
    await liveView.locator('[data-slot="data-list"] li button').first().click();
  }
  const dialog = page.locator('[data-slot="dialog"][data-size="wide"]');
  await dialog.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Search filtering + empty recovery restores live rows.
  const connSearch = liveView.locator('[data-slot="query-search"] input');
  await connSearch.fill("zzznomatch999");
  const connEmpty = liveView.locator('[data-slot="empty-result"][data-kind="filtered"]');
  await connEmpty.waitFor();
  await connEmpty.getByRole("button").first().click();
  await connEmpty.waitFor({ state: "hidden" });

  // Deep-link URL params (?src=&proto=) populate ActiveFilterBar cleanly.
  await page.goto(`${baseUrl}/#/insights/connections?src=192.0.2.30&proto=tcp`);
  const connActiveBar = page.locator('[data-slot="connections-live-view"] [data-slot="active-filter-bar"]');
  await connActiveBar.filter({ hasText: "192.0.2.30" }).waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Switch SegmentedControl to History tab, verify server-side pagination, anchored window, src_port sort + detail modal.
  const histEndTimes = [];
  const observeHistoryReq = (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/api/v1/metrics/connections/history") {
      histEndTimes.push(url.searchParams.get("end_time"));
    }
  };
  page.on("request", observeHistoryReq);
  await page.goto(`${baseUrl}/#/insights/connections?tab=history`);
  const histView = page.locator('[data-slot="connections-history-view"]');
  await histView.waitFor();
  await histView.locator('[data-slot="server-pager"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Verify `sort_key=port` affordance sits on Source column (NOT Destination) on desktop.
  if (!isMobile) {
    await histView.locator('tbody tr[data-row-id]').first().waitFor();
    const headers = histView.locator('[data-slot="sort-header"]');
    assert.equal(await headers.nth(1).locator("button").count(), 1);
    assert.equal(await headers.nth(2).locator("button").count(), 0);
  } else {
    await histView.locator('[data-slot="data-list"] li button').first().waitFor();
  }

  // Paging keeps anchored `end_time` steady rather than sliding with Date.now().
  const histNextBtn = histView.locator('[data-slot="server-pager"]').getByRole("button", { name: copy.connections.history.nextPage });
  if (await histNextBtn.isEnabled()) {
    const page2Resp = page.waitForResponse((res) => res.url().includes("/api/v1/metrics/connections/history") && res.url().includes("offset=50"));
    await histNextBtn.click();
    await page2Resp;
    assert.ok(histEndTimes.length >= 2);
    assert.equal(histEndTimes.at(-1), histEndTimes.at(-2));
  }
  page.off("request", observeHistoryReq);

  if (!isMobile) {
    await histView.locator('tbody tr[data-row-id]').first().locator("td").nth(5).click();
  } else {
    await histView.locator('[data-slot="data-list"] li button').first().click();
  }
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Switch to IP Stats and Interface Metrics tabs.
  await page.getByRole("radio", { name: copy.connections.tabs.ip, exact: true }).click();
  await page.locator('[data-slot="connections-ip-view"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  await page.getByRole("radio", { name: copy.connections.tabs.iface, exact: true }).click();
  await page.locator('[data-slot="connections-iface-view"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Aggregate metric status `failed` (unrelated collector error) shows non-blocking warning while keeping data live.
  await page.goto(`${baseUrl}/?mockMetrics=partial_fail#/insights/connections`);
  await page.locator('[data-slot="metric-status-warning"]').waitFor();
  await page.locator('[data-slot="connections-live-view"]').waitFor();
  assert.equal(await page.locator('[data-slot="connections-collector-disabled"]').count(), 0);

  // Transient capabilities HTTP 503 shows retryable probe error, NOT "not enabled".
  await page.goto(`${baseUrl}/?mockCaps=503#/insights/connections?tab=history`);
  await page.locator('[data-slot="connections-history-probe-error"]').waitFor();
  assert.equal(await page.locator('[data-slot="connections-history-unavailable"]').count(), 0);

  // Live endpoint 404 renders honest unavailable state rather than measured empty.
  await page.goto(`${baseUrl}/?mockLive=missing#/insights/connections`);
  await page.locator('[data-slot="connections-live-unavailable"]').waitFor();

  // Honest gating when persisted history is unavailable: NEVER render raw `metric_persistent`.
  await page.goto(`${baseUrl}/?mockHistory=absent#/insights/connections?tab=history`);
  const histUnavail = page.locator('[data-slot="connections-history-unavailable"]');
  await histUnavail.waitFor();
  assert.doesNotMatch(await connWorkbench.innerText(), /metric_persistent/);

  // Honest collector-disabled state: never fakes zero.
  await page.goto(`${baseUrl}/?mockMetrics=disabled#/insights/connections`);
  await page.locator('[data-slot="connections-collector-disabled"]').waitFor();

  // --- Page 2: /insights/dns ---
  await page.goto(`${baseUrl}/#/insights/dns`);
  const dnsWorkbench = page.locator('[data-slot="dns-logs-workbench"]');
  await dnsWorkbench.waitFor();
  await dnsWorkbench.locator('[data-slot="dns-summary-strip"]').waitFor();
  const dnsTable = dnsWorkbench.locator('[data-slot="dns-logs-table"]');
  await dnsTable.waitFor();
  await dnsTable.locator('[data-slot="dns-server-pager"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // DNS log presets render clean label-only pills (no contradictory 5m-summary numbers).
  const allPresetText = (await dnsTable.getByRole("tab").first().innerText()).trim();
  assert.equal(allPresetText, copy.dnsLogs.presets.all);

  // Typing tokenized query preserves spaces verbatim and debounces requests (no per-keystroke storm).
  const dnsSearch = dnsTable.locator('[data-slot="query-search"] input');
  let dnsSearchReqs = 0;
  const countDnsReqs = (req) => {
    if (new URL(req.url()).pathname === "/api/v1/metrics/dns/history") dnsSearchReqs++;
  };
  page.on("request", countDnsReqs);
  await dnsSearch.click();
  await dnsSearch.pressSequentially("type:A src:192.0.2.30", { delay: 15 });
  assert.equal(await dnsSearch.inputValue(), "type:A src:192.0.2.30");
  await dnsTable.locator('[data-slot="active-filter-bar"]').filter({ hasText: "192.0.2.30" }).waitFor();
  assert.ok(dnsSearchReqs <= 2, `Expected debounced DNS search (<=2 requests), got ${dnsSearchReqs}`);
  page.off("request", countDnsReqs);
  await dnsTable.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: copy.collection.clearAll }).click();

  // Quick preset filter ([Slow >200ms] & [Blocked]) updates ActiveFilterBar honestly.
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.slow }).click();
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.block }).click();
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.all }).click();

  // Click a DNS log row -> centered wide ModalDialog -> "Trace domain" opens DomainTraceDrawer.
  if (!isMobile) {
    await dnsTable.locator('tbody tr[data-row-id]').first().locator("td").nth(3).click();
  } else {
    await dnsTable.locator('[data-slot="data-list"] li button').first().click();
  }
  await dialog.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await dialog.locator('[data-action="trace-dns-domain"]').click();
  await dialog.waitFor({ state: "hidden" });
  const traceDrawer = page.locator('[data-slot="drawer"]');
  await traceDrawer.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await page.keyboard.press("Escape");
  await traceDrawer.waitFor({ state: "hidden" });

  // Outcome preset replaces conflicting `?status=normal` token cleanly.
  await page.goto(`${baseUrl}/#/insights/dns?status=normal`);
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  const blockRespPromise = page.waitForResponse((res) =>
    res.url().includes("/api/v1/metrics/dns/history") && new URL(res.url()).searchParams.get("status") === "block",
  );
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.block }).click();
  await blockRespPromise;

  // Deep-link URL params (?domain=&status=) work cleanly.
  await page.goto(`${baseUrl}/#/insights/dns?domain=blocked.example&status=block`);
  const dnsActiveBar = page.locator('[data-slot="dns-logs-table"] [data-slot="active-filter-bar"]');
  await dnsActiveBar.filter({ hasText: "blocked.example" }).waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Partial collector failure keeps DNS summary & logs live with non-blocking warning.
  await page.goto(`${baseUrl}/?mockMetrics=partial_fail#/insights/dns`);
  await page.locator('[data-slot="metric-status-warning"]').waitFor();
  await page.locator('[data-slot="dns-logs-table"]').waitFor();
  assert.equal(await page.locator('[data-slot="dns-collector-disabled"]').count(), 0);

  // Transient capabilities HTTP 503 shows probe error rather than false "not enabled".
  await page.goto(`${baseUrl}/?mockCaps=503#/insights/dns`);
  await page.locator('[data-slot="dns-history-probe-error"]').waitFor();
  assert.equal(await page.locator('[data-slot="dns-history-unavailable"]').count(), 0);

  // Honest gating when persisted DNS history is unavailable: summary stays visible, logs show explanation.
  await page.goto(`${baseUrl}/?mockHistory=absent#/insights/dns`);
  await page.locator('[data-slot="dns-summary-strip"]').waitFor();
  await page.locator('[data-slot="dns-history-unavailable"]').waitFor();
  assert.doesNotMatch(await dnsWorkbench.innerText(), /metric_persistent/);
}

export async function checkDnsLivePolling(browser, baseUrl) {
  const locale = "en-US";
  const copy = loadLocaleCopy(locale);
  const isDnsHistory = (url) => new URL(url).pathname === "/api/v1/metrics/dns/history";
  for (const { width, height } of VIEWPORTS.filter(({ width }) => width === 390 || width === 1024)) {
    const page = await browser.newPage({ locale, viewport: { width, height }, reducedMotion: "reduce" });
    page.setDefaultTimeout(8000);
    try {
      await page.addInitScript(() => localStorage.setItem("landscape_vista_mock_scenario", "power"));
      await page.clock.install();
      let requests = 0;
      page.on("request", (request) => { if (isDnsHistory(request.url())) requests++; });
      const pollTick = () => page.clock.fastForward(5100);
      async function expectPoll() {
        await Promise.all([
          page.waitForResponse((response) => isDnsHistory(response.url()) && response.ok()),
          pollTick(),
        ]);
      }
      async function expectPaused(message) {
        const before = requests;
        await pollTick();
        assert.equal(requests, before, `${width}px: ${message}`);
      }

      await page.goto(`${baseUrl}/#/insights/dns`);
      const isMobile = width < 768;
      const rows = page.locator(isMobile ? 'button[data-row-id]' : 'tr[data-row-id]');
      const row = page.locator('[data-slot="dns-logs-table"]').locator(rows).first();
      await row.waitFor();
      await expectPoll();

      await (isMobile ? row : row.locator("td").nth(3)).click();
      const dialog = page.locator('[data-slot="dialog"]');
      await dialog.waitFor();
      await expectPaused("DNS logs polled while the detail dialog was open");
      await dialog.getByRole("button", { name: copy.dnsLogs.detail.close, exact: true }).first().click();
      await dialog.waitFor({ state: "hidden" });
      await row.and(page.locator(":focus")).waitFor();
      await expectPoll();

      await page.keyboard.press("Tab");
      await row.focus();
      await row.and(page.locator(":focus-visible")).waitFor();
      await expectPaused("DNS logs polled while a row had keyboard focus");
      await page.keyboard.press(isMobile ? "Shift+Tab" : "Escape");
      await expectPoll();
    } finally {
      await page.close();
    }
  }
}

export async function checkMemoryFlow(page, baseUrl, copy) {
  await page.goto(`${baseUrl}/#/insights/memory`);
  const snapshot = page.locator('[data-slot="memory-snapshot"]');
  const idleSnapshot = page.locator('[data-slot="memory-snapshot"][aria-busy="false"]');
  await idleSnapshot.waitFor();
  const previous = await snapshot.locator("time").getAttribute("datetime");
  const refreshResponse = page.waitForResponse(
    (res) => res.url().endsWith("/self-monitor/memory/modules") && res.status() === 200,
  );
  await snapshot.locator('[data-action="refresh-memory"]').click();
  await refreshResponse;
  await snapshot.locator(`time:not([datetime="${previous}"])`).waitFor();
  await idleSnapshot.waitFor();
  let probes = 0;
  const observe = (request) => { if (request.url().endsWith("/self-monitor/memory/modules")) probes++; };
  page.on("request", observe);
  for (const mode of ["absent", "missing"]) {
    await page.goto(`${baseUrl}/?mockMemory=${mode}#/insights/memory`);
    await snapshot.getByRole("status").filter({ hasText: copy.memory.unavailable }).waitFor();
    assert.equal(await page.locator('[data-slot="memory-modules"]').count(), 0);
    assert.equal(probes, mode === "absent" ? 0 : 1);
    assert.doesNotMatch(await snapshot.innerText(), /mem_track/);
  }
  page.off("request", observe);
}
