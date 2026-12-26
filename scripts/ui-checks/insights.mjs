import assert from "node:assert/strict";
import { VIEWPORTS, loadLocaleCopy } from "./browser.mjs";
import { assertZeroHoverDisplacement, inspectPageInvariants } from "./invariants.mjs";

async function sortFirstColumn(ledger) {
  const header = ledger.locator('[data-slot="sort-header"]').first();
  await header.locator("button").click();
  await header.and(ledger.page().locator('[aria-sort="ascending"], [aria-sort="descending"]')).waitFor();
}

export async function checkTrafficAttributionFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;
  await page.goto(`${baseUrl}/#/insights/traffic`);
  const table = page.locator('[data-slot="traffic-attribution-table"]');
  await table.waitFor();
  // The lazy diagram moves every row below it when its fallback unmounts.
  const toggleDiagram = table.locator('[data-action="toggle-traffic-diagram"]');
  assert.equal(await toggleDiagram.getAttribute("aria-expanded"), "true");
  await table.locator(isMobile ? "#traffic-diagram svg:visible" : "#traffic-diagram svg defs")
    .first().waitFor({ state: "attached" });
  const toolbar = table.locator('[data-slot="workbench-bar"]');
  const windowPicker = toolbar.getByRole("button", { name: new RegExp(copy.insights.traffic.windowLabel) });
  assert.ok((await windowPicker.getAttribute("aria-label")).endsWith(copy.insights.traffic.windows["5m"]));
  assert.equal(await toolbar.getByRole("button", { name: copy.insights.traffic.directions.total }).getAttribute("aria-pressed"), "true");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Historical long-tail row group renders and expands cleanly
  const longTailGroup = table.locator('[data-slot="row-group"] button').first();
  if (await longTailGroup.count()) {
    await longTailGroup.click();
    await longTailGroup.and(page.locator('[aria-expanded="true"]')).waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  }

  // Search filtering + empty recovery button restores results cleanly
  const searchInput = table.locator('[data-slot="query-search"] input');
  await searchInput.fill("zzznomatch999");
  const emptyFiltered = table.locator('[data-slot="ledger-frame"] [data-slot="empty-result"][data-kind="filtered"]');
  await emptyFiltered.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await emptyFiltered.getByRole("button").first().click();
  await emptyFiltered.waitFor({ state: "hidden" });

  await toolbar.getByRole("button", { name: copy.collection.filterAndSort }).click();
  const drawer = page.locator(isMobile ? '[data-slot="drawer"]' : '[data-slot="workbench-popover"]:popover-open');
  await drawer.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  if (isMobile) {
    const routeGroup = drawer.locator('[data-facet-group="route"]');
    const exitGroup = drawer.locator('[data-facet-group="exit"]');
    const routeOpts = routeGroup.locator('button[aria-pressed]');
    assert.ok(await routeOpts.count() >= 2, "Expected multiple Flow facets");
    await routeOpts.nth(0).click();
    await routeOpts.nth(1).click();
    const exitOpts = exitGroup.locator('button[aria-pressed]');
    assert.ok(await exitOpts.count() >= 2, "Expected multiple Exit facets from the selected flows");
    await exitOpts.nth(0).click();
    assert.equal(await drawer.locator('[data-facet-group] button[aria-pressed="true"]').count(), 3);
    await drawer.getByRole("button", { name: copy.collection.mobileClearAll }).click();
    assert.equal(await drawer.locator('[data-facet-group] button[aria-pressed="true"]').count(), 0);
  } else {
    const facets = drawer.locator('button[data-slot="facet-popover"]');
    assert.ok(await facets.count() >= 2, "Expected multiple desktop facets");
    await facets.first().click();
    await facets.first().and(page.locator('[aria-expanded="true"]')).waitFor();
    await facets.nth(1).click();
    await facets.nth(1).and(page.locator('[aria-expanded="true"]')).waitFor();
    await facets.nth(1).click();
  }
  if (isMobile) {
    await drawer.getByRole("button", { name: copy.collection.mobileDone }).click();
  } else {
    await page.keyboard.press("Escape");
  }
  await drawer.waitFor({ state: "hidden" });
  assert.equal(await table.locator('[data-slot="active-filter-bar"]').count(), 0);
  assert.ok(!page.url().includes("route=") && !page.url().includes("exit="));

  if (!isMobile) {
    await sortFirstColumn(table);

    // Pointer click on a table row must NOT activate keyboard focus chrome; keyboard j/ArrowDown does.
    const firstRow = table.locator('tbody tr[data-row-id]').first();
    await firstRow.locator("td").nth(2).click();
    assert.equal(await firstRow.getAttribute("data-focused"), null);
    await page.keyboard.press("ArrowDown");
    assert.equal(await table.locator('tbody tr[data-focused="true"]').count(), 1);
    await page.keyboard.press("Escape");
    assert.equal(await table.locator('tbody tr[data-focused="true"]').count(), 0);

    const clusterBtn = table.locator('[data-slot="flow-dot-cluster"]:visible').first();
    if (await clusterBtn.count()) {
      await clusterBtn.click();
      await clusterBtn.and(page.locator('[aria-expanded="true"]')).waitFor();
      assert.deepEqual(await inspectPageInvariants(page, viewport), []);
      // Clicking "Filter only this flow" replaces route filter and collapses multi-flow device to single flow
      const filterOnlyBtn = table.locator(`button[aria-label="${copy.insights.traffic.table.filterOnlyFlow}"]`).first();
      await filterOnlyBtn.click({ force: true });
      await table.locator('[data-slot="active-filter-bar"]').waitFor();
      await table.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: copy.collection.clearAll }).click();
    }
  }

  // One window control drives both the diagram and the ledger.
  await windowPicker.click();
  await page.getByRole("option", { name: copy.insights.traffic.windows.live, exact: true }).click();
  const pause = table.locator('[data-action="pause-traffic-live"]');
  await pause.click();
  assert.equal(await pause.innerText(), copy.collection.resumeLive);
  await pause.click();
  assert.equal(await pause.innerText(), copy.collection.pauseLive);
  await page.mouse.move(0, 0);
  const silentGroup = table.locator('[data-slot="row-group"] button').first();
  if (await silentGroup.count()) {
    await silentGroup.click();
    await silentGroup.and(page.locator('[aria-expanded="true"]')).waitFor();
  }
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  if (await toggleDiagram.getAttribute("aria-expanded") === "false") await toggleDiagram.click();
  const diagram = table.locator("#traffic-diagram");
  await diagram.waitFor();
  await searchInput.fill("zzznomatch999");
  await diagram.locator('[data-slot="empty-result"][data-kind="filtered"]').waitFor();
  await emptyFiltered.waitFor();
  await searchInput.fill("");
  await emptyFiltered.waitFor({ state: "hidden" });

  // Inspecting a filtered device in place preserves the current traffic workbench.
  await page.goto(`${baseUrl}/#/insights/traffic`);
  await table.waitFor();
  await page.goto(`${baseUrl}/#/insights/traffic?ip=192.0.2.30`);
  const activeBar = table.locator('[data-slot="active-filter-bar"]').filter({ hasText: "192.0.2.30" });
  await activeBar.waitFor();
  const upload = toolbar.getByRole("button", { name: copy.insights.traffic.directions.upload, exact: true });
  await upload.click();
  const deviceButton = table.locator('[data-slot="identity-cell"]').getByRole("button", { name: "Living Room TV", exact: true }).first();
  await deviceButton.scrollIntoViewIfNeeded();
  const trafficUrl = page.url();
  const timeWindow = await windowPicker.getAttribute("aria-label");
  const scrollTop = await page.evaluate(() => globalThis.scrollY);
  await deviceButton.click();

  const detail = page.getByRole("dialog", { name: "Living Room TV", exact: true });
  const openInDevices = detail.getByRole("button", { name: copy.overview.deviceDrawer.openInDevices, exact: true });
  await openInDevices.waitFor();
  assert.equal(page.url(), trafficUrl);
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "hidden" });
  assert.equal(page.url(), trafficUrl);
  assert.ok(await activeBar.isVisible());
  assert.equal(await upload.getAttribute("aria-pressed"), "true");
  assert.equal(await windowPicker.getAttribute("aria-label"), timeWindow);
  assert.equal(await page.evaluate(() => globalThis.scrollY), scrollTop);

  // The drawer is the explicit path to Devices, and Back restores the traffic deep link.
  await deviceButton.click();
  await openInDevices.click();
  await page.waitForURL(/#\/devices\?device=dev-tv$/);
  await page.locator('[data-slot="dialog"]').getByRole("heading", { name: /Living Room TV/ }).waitFor();
  await page.goBack();
  await activeBar.waitFor();
  await page.goBack();
  await activeBar.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#/insights/traffic");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Deep-link `?flow=102` resolves human-readable flow name ("HK Stream") in ActiveFilterBar
  await page.goto(`${baseUrl}/#/insights/traffic?flow=102`);
  await table.locator('[data-slot="active-filter-bar"]').filter({ hasText: "HK Stream" }).waitFor();
  await table.locator('a[href*="/network/flows"]').first().waitFor();
  if (isMobile || viewport.width === 1366) {
    const scopedUrl = page.url();
    await page.keyboard.press("Control+k");
    const command = page.getByRole("dialog", { name: copy.command.title, exact: true });
    const search = command.getByRole("textbox");
    await search.fill("Living Room TV");
    await command.getByRole("button", { name: /Living Room TV/ }).click();
    const profile = page.locator('[data-slot="dialog"]').getByRole("heading", { name: /Living Room TV/ });
    await profile.waitFor();
    assert.equal(page.url(), scopedUrl);
    await page.keyboard.press("Escape");
    await command.waitFor();
    assert.equal(await search.inputValue(), "Living Room TV");
    await page.keyboard.press("Escape");
    await command.waitFor({ state: "hidden" });
    assert.equal(page.url(), scopedUrl);
  }
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

export async function checkDevicesFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;
  await page.goto(`${baseUrl}/#/devices`);
  const workbench = page.locator('[data-slot="devices-workbench"]');
  await workbench.waitFor();
  await workbench.locator('[data-slot="query-search"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  const onlineSummary = workbench.locator('[data-slot="device-online-summary"]');
  await onlineSummary.waitFor();
  const [online, total] = (await onlineSummary.innerText()).match(/\d+/g).map(Number);
  assert.ok(total >= 50 && online < total, "Power includes a realistic mix of online and offline devices");
  if (viewport.width >= 1366) {
    const sidebarDeviceCount = page.locator('[data-slot="sidebar"] a[href="#/devices"] > span').last();
    await sidebarDeviceCount.waitFor();
    assert.equal(Number(await sidebarDeviceCount.innerText()), online);
  }
  const scan = workbench.locator('[data-slot="devices-scan-summary"]');
  const subnetTrend = scan.locator('[data-slot="subnet-scan-trend"]:visible');
  await subnetTrend.first().waitFor();
  assert.ok(await subnetTrend.evaluateAll((charts) => charts.every((chart) => chart.querySelectorAll("rect").length === 12)));
  await scan.locator('[data-action="select-summary-subnet"]').first().click();
  assert.equal(await scan.locator('[data-action="select-summary-subnet"]').first().getAttribute("aria-pressed"), "true");
  await scan.locator('[data-action="select-summary-subnet"]').first().click();
  const details = scan.getByRole("button", { name: copy.devices.stage.viewDetails, exact: true });
  const first = workbench.locator('[data-ledger-row]').first();
  await assertZeroHoverDisplacement(page, first, ['[data-slot="workspace-card"]', '[data-slot="workbench-bar"]'], { expectTooltip: false });
  const presence = first.locator('[data-slot="presence-ribbon"]:visible');
  if (await presence.count()) assert.equal(await presence.locator("rect").count(), 12);
  const network = workbench.locator('tbody [data-slot="device-network-tracks"]');
  if (!isMobile) {
    const positions = await network.evaluateAll((tracks) => tracks.map((track) => ({
      ip: track.firstElementChild.getBoundingClientRect().left,
      badge: track.querySelector('[data-slot="ip-source-badge"]')?.getBoundingClientRect().left,
      copy: track.querySelector('[data-slot="copy-chip"] svg')?.getBoundingClientRect().right,
    })));
    for (const key of ["ip", "badge", "copy"]) {
      const readings = positions.map((track) => track[key]).filter(Number.isFinite);
      assert.ok(readings.length > 1 && Math.max(...readings) - Math.min(...readings) <= 1, `Aligned ${key} tracks`);
    }
    const sample = network.filter({ has: page.locator('[data-slot="ip-source-badge"]') }).first();
    const sampleCopy = sample.locator('[data-slot="copy-chip"]');
    const badge = sample.locator('[data-slot="ip-source-badge"]');
    const bounds = await badge.boundingBox();
    await sampleCopy.hover();
    assert.deepEqual(await badge.boundingBox(), bounds, "Copy affordance leaves the source badge in place");
    assert.equal(await workbench.locator('[data-slot="device-live-rate"] .vista-smooth-bar').count(), 0);
  }
  const rowY = (await first.boundingBox()).y;
  await details.click();
  await workbench.locator('[data-slot="devices-stage"]:visible').waitFor();
  assert.equal((await first.boundingBox()).y, rowY);
  await page.keyboard.press("Escape");

  const sort = workbench.locator('[data-action="open-live-sort"]');
  await sort.click();
  const sorting = workbench.locator('[data-slot="workbench-popover"]:popover-open');
  await sorting.getByRole("heading", { name: copy.collection.sortLabel }).waitFor();
  for (const label of [copy.devices.columns.rate, copy.devices.columns.device, copy.devices.columns.ipv4,
    copy.devices.columns.iface, copy.devices.columns.presence, copy.devices.columns.lastActive]) {
    await sorting.getByRole("button", { name: label, exact: true }).waitFor();
  }
  await sorting.getByRole("button", { name: copy.devices.columns.iface, exact: true }).click();
  assert.ok((await sort.getAttribute("aria-label")).includes(copy.devices.columns.iface));
  await sorting.getByRole("switch").click();
  assert.equal(await sorting.getByRole("switch").getAttribute("aria-checked"), "false");
  await sorting.getByRole("button", { name: copy.collection.sortNow, exact: true }).click();
  await sorting.waitFor({ state: "hidden" });

  const views = workbench.locator('[data-slot="workbench-view-tabs"]');
  for (const label of [
    copy.devices.presets.online,
    copy.devices.presets.staticShort,
    copy.devices.presets.guest,
    copy.devices.presets.all,
  ]) {
    await views.getByRole("button", { name: label, exact: true }).click();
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

  // Filters retain facets and secondary views.
  const filterTrigger = workbench.locator('[data-action="open-device-filters"]');
  const filters = workbench.locator('[popover]:popover-open').filter({
    has: page.getByRole("heading", { name: copy.devices.presetsLabel }),
  });
  await filterTrigger.click();
  await filters.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  const facets = filters.locator('[data-slot="facet-popover"]');
  await facets.first().waitFor();
  assert.equal(await facets.count(), 3, "Expected Interface, IP Source, and Tags facets on power scenario");
  await facets.first().click();
  await page.getByRole("listbox", { name: copy.devices.facets.iface }).waitFor();
  await page.keyboard.press("Escape");
  await filters.getByRole("button", { name: copy.devices.presets.mismatch, exact: true }).click();
  await activeBar.filter({ hasText: copy.devices.presets.mismatch }).waitFor();
  await filters.getByRole("button", { name: copy.collection.mobileDone }).click();
  await activeBar.getByRole("button", { name: copy.collection.clearAll, exact: true }).click();
  await activeBar.waitFor({ state: "hidden" });

  if (!isMobile) await sortFirstColumn(workbench);
  await searchInput.fill("Living Room TV");
  await searchInput.blur();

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
  assert.equal(await dialog.locator('[data-presence-slot]').count(), 24);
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
  const tagEditor = dialog.locator('[data-slot="device-tags-field"]');
  const tagText = tagEditor.getByRole("textbox");
  await tagText.fill("Gaming");
  const tagColor = tagEditor.locator('input[type="radio"]:checked');
  const previousColor = await tagColor.inputValue();
  await tagColor.press("ArrowRight");
  assert.notEqual(await tagColor.inputValue(), previousColor);
  await tagText.press("Enter");
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();

  // Save device edits
  await dialog.locator('[data-action="save-device"]').click();
  await dialog.waitFor({ state: "hidden" });

  if (isMobile || viewport.width === 1366) {
    await checkDeviceHistory(page, baseUrl, workbench, dialog, copy, isMobile);
  }

  await page.goto(`${baseUrl}/#/services/gateway`);
  await page.locator('[data-slot="proxy-rule-row"]').first().waitFor();
  const originalUrl = page.url();
  await page.keyboard.press("Control+k");
  const command = page.getByRole("textbox", { name: copy.command.triggerLabel });
  await command.fill("Cold Backup Box");
  await page.getByRole("button", { name: /Cold Backup Box/ }).click();
  await dialog.waitFor();
  await dialog.getByText("Cold Backup Box", { exact: true }).first().waitFor();
  assert.equal(page.url(), originalUrl);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await command.waitFor();
  assert.equal(await command.inputValue(), "Cold Backup Box");
  await page.keyboard.press("Escape");
  await command.waitFor({ state: "hidden" });
  assert.equal(page.url(), originalUrl);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

async function checkDeviceHistory(page, baseUrl, workbench, dialog, copy, isMobile) {
  const searchInput = workbench.locator('[data-slot="query-search"] input');
  const activeBar = workbench.locator('[data-slot="active-filter-bar"]');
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
}

async function checkLedgerDensity(workbench, ledger, viewport) {
  if (viewport.width < 1024) return;
  const barLocator = workbench.locator('[data-slot="workbench-bar"]');
  await barLocator.waitFor();
  await ledger.locator("tbody tr[data-row-id]").first().waitFor();
  const ledgerSlot = await ledger.getAttribute("data-slot");
  const { bar, row } = await workbench.evaluate((root, slot) => {
    const rect = (el) => {
      if (!el) return null;
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 ? { y: box.y, height: box.height } : null;
    };
    const barEl = root.querySelector('[data-slot="workbench-bar"]');
    const scope = slot ? root.querySelector(`[data-slot="${slot}"]`) : root;
    const rowEl = scope?.querySelector("tbody tr[data-row-id]") ?? null;
    return { bar: rect(barEl), row: rect(rowEl) };
  }, ledgerSlot);
  assert.ok(bar && row);
  assert.ok(row.y >= bar.y + bar.height - 1, "Controls precede the first row");
}

async function checkDefaultChart(container, panelId, stage = `#${panelId}`) {
  const toggle = container.locator(`[aria-controls="${panelId}"]`);
  const chart = container.locator(stage);
  await chart.waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await toggle.click();
  await chart.waitFor({ state: "hidden" });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.click();
  await chart.waitFor();
}

export async function checkConnectionsFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;

  await page.goto(`${baseUrl}/#/insights/connections`);
  const connWorkbench = page.locator('[data-slot="connections-workbench"]');
  await connWorkbench.waitFor();
  const liveView = connWorkbench.locator('[data-slot="connections-live-view"]');
  await liveView.waitFor();
  await connWorkbench.locator('[data-slot="connections-global-strip"]').waitFor();
  await checkDefaultChart(connWorkbench, "connections-scatter");
  await checkLedgerDensity(connWorkbench, liveView, viewport);
  if (!isMobile) {
    for (const name of ["connection-path-protocol", "connection-path-arrow", "connection-path-destination", "connection-route-interface"]) {
      const targets = liveView.locator(`[data-slot="${name}"]:visible`);
      if (name === "connection-route-interface" && await targets.count() === 0) continue;
      const positions = await targets.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left));
      assert.ok(positions.length > 1 && Math.max(...positions) - Math.min(...positions) <= 1, `Aligned ${name}`);
    }
  }

  const filterTrigger = connWorkbench.locator('[data-action="open-insight-filters"]');
  assert.equal((await filterTrigger.innerText()).trim(), copy.collection.filterAndSort);
  await filterTrigger.click();
  const filters = page.locator(isMobile ? '[data-slot="drawer"]' : '[data-slot="workbench-popover"]:popover-open');
  await filters.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await page.keyboard.press("Escape");
  await filters.waitFor({ state: "hidden" });

  const sortTrigger = connWorkbench.locator('[data-action="open-live-sort"]');
  await sortTrigger.click();
  const sortMenu = connWorkbench.locator('[data-slot="workbench-popover"]:popover-open');
  assert.equal(await sortMenu.getByRole("switch").getAttribute("aria-checked"), "false");
  await page.keyboard.press("Escape");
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
  const connectionUrl = page.url();
  const inspectSource = dialog.locator('[data-action="inspect-source-device"]');
  await inspectSource.click();
  const deviceDetails = page.getByRole("dialog", { name: "Living Room TV", exact: true });
  await deviceDetails.getByRole("button", { name: copy.overview.deviceDrawer.openInDevices }).waitFor();
  assert.equal(page.url(), connectionUrl);
  await deviceDetails.getByRole("button", { name: copy.connections.detail.backToConnection }).click();
  await inspectSource.waitFor();
  assert.equal(page.url(), connectionUrl);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Search filtering + empty recovery restores live rows.
  const connSearch = connWorkbench.locator('[data-slot="query-search"] input');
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
  await checkDefaultChart(connWorkbench, "history-volume-panel", '[data-slot="history-volume-stage"]');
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

  const historySort = connWorkbench.locator('[data-action="open-sort"]');
  await historySort.click();
  const historySortMenu = connWorkbench.locator('[data-slot="workbench-popover"]:popover-open');
  const sorted = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/v1/metrics/connections/history" && url.searchParams.get("sort_key") === "port";
  });
  await historySortMenu.getByRole("button", { name: copy.connections.history.filterSrcPort, exact: true }).click();
  await sorted;
  await historySortMenu.waitFor({ state: "hidden" });
  assert.ok((await historySort.getAttribute("aria-label")).includes(copy.connections.history.filterSrcPort));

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
  await page.getByRole("button", { name: copy.connections.tabs.ip, exact: true }).click();
  await page.locator('[data-slot="connections-ip-view"]').waitFor();
  await checkDefaultChart(connWorkbench, "ip-ranking-panel");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Verify the request parameters once for each list/table implementation.
  if (isMobile || viewport.width === 1366) await checkHistoryIpDrilldown(page, baseUrl, copy, isMobile);

  await page.getByRole("button", { name: copy.connections.tabs.iface, exact: true }).click();
  await page.locator('[data-slot="connections-iface-view"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  if (viewport.width === 390) {
    const narrow = { width: 360, height: viewport.height };
    await page.setViewportSize(narrow);
    await page.goto(`${baseUrl}/?mockHistory=absent#/insights/connections`);
    await connWorkbench.locator('[data-action="open-live-sort"]').waitFor();
    assert.deepEqual(await inspectPageInvariants(page, narrow), []);
  }
}

export async function checkDnsLogsFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;
  const dialog = page.locator('[data-slot="dialog"][data-size="wide"]');
  await page.goto(`${baseUrl}/#/insights/dns`);
  const dnsWorkbench = page.locator('[data-slot="dns-logs-workbench"]');
  await dnsWorkbench.waitFor();
  const dnsTable = dnsWorkbench.locator('[data-slot="dns-logs-table"]');
  await dnsTable.waitFor();
  await dnsTable.locator('[data-slot="dns-server-pager"]').waitFor();
  await checkLedgerDensity(dnsWorkbench, dnsTable, viewport);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  const charts = dnsWorkbench.locator('[data-action="toggle-dns-charts"]');
  const summary = dnsWorkbench.locator('[data-slot="dns-summary-strip"]');
  const resultCount = dnsWorkbench.locator('[data-slot="dns-filtered-result-count"]');
  assert.equal(await charts.getAttribute("aria-expanded"), "true");
  assert.equal(await charts.innerText(), copy.dnsLogs.stage.hideCharts);
  await resultCount.waitFor();
  await summary.getByText(copy.dnsLogs.summary.windowTitle.replace("{{window}}", copy.dnsLogs.windows["5m"])).waitFor();
  await summary.locator('[data-slot="dns-dual-stage"]').waitFor();
  await resultCount.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await charts.click();
  await summary.waitFor({ state: "hidden" });
  assert.equal(await charts.innerText(), copy.dnsLogs.stage.showCharts);
  await charts.click();
  await summary.locator('[data-slot="dns-dual-stage"]').waitFor();
  await charts.click();

  // The outcome picker has labels only. Counts belong to log results and the window summary.
  const preset = dnsWorkbench.getByRole("button", { name: new RegExp(copy.dnsLogs.presetsLabel) });
  const pickPreset = async (label) => {
    await preset.click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  assert.equal((await preset.innerText()).trim(), copy.dnsLogs.presets.all);

  // Typing tokenized query preserves spaces verbatim and debounces requests.
  const dnsSearch = dnsWorkbench.locator('[data-slot="query-search"] input');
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
  await pickPreset(copy.dnsLogs.presets.slow);
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  await pickPreset(copy.dnsLogs.presets.block);
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  await pickPreset(copy.dnsLogs.presets.all);

  // Replay logged A, AAAA and HTTPS records without substituting the request type or context.
  for (const type of ["A", "AAAA", "HTTPS"]) {
    await dnsSearch.fill(`type:${type}`);
    await dnsSearch.blur();
    await dnsTable.locator('[data-slot="active-filter-bar"]').getByText(`${copy.dnsLogs.tokenType}: ${type}`, { exact: true }).waitFor();
    // The filter chip appears while the previous rows can still be on screen.
    await dnsWorkbench.and(page.locator('[aria-busy="false"]')).waitFor();
    const rows = dnsTable.locator(isMobile ? 'button[data-row-id]' : 'tr[data-row-id]');
    const row = rows.filter({ has: page.getByText(type, { exact: true }) }).first();
    const identity = JSON.parse((await row.getAttribute("data-row-id")).replace(/:\d+$/, ""));
    await (isMobile ? row : row.locator("td").nth(3)).click();
    await dialog.waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
    await dialog.locator('[data-action="trace-dns-domain"]').click();
    await dialog.waitFor({ state: "hidden" });
    const traceDrawer = page.locator('[data-slot="drawer"]');
    const logged = traceDrawer.locator('[data-slot="trace-logged-query"] dd');
    await logged.first().waitFor();
    assert.deepEqual(await logged.allTextContents(), [identity[2], type, `#${identity[4]}`, identity[1]]);
    await traceDrawer.locator('[data-slot="trace-live-check"]').getByText(`${type} · #${identity[4]}`).waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
    await page.keyboard.press("Escape");
    await traceDrawer.waitFor({ state: "hidden" });
  }

  // Outcome preset replaces conflicting `?status=normal` token cleanly.
  await page.goto(`${baseUrl}/#/insights/dns?status=normal`);
  await dnsTable.locator('[data-slot="active-filter-bar"]').filter({ hasText: copy.dnsLogs.outcomes.normal }).waitFor();
  const blockRespPromise = page.waitForResponse((res) =>
    res.url().includes("/api/v1/metrics/dns/history") && new URL(res.url()).searchParams.get("status") === "block",
  );
  await pickPreset(copy.dnsLogs.presets.block);
  await page.mouse.move(0, 0);
  await blockRespPromise;

  // Deep-link URL params (?domain=&status=) work cleanly.
  await page.goto(`${baseUrl}/#/insights/dns?domain=blocked.example&status=block`);
  const dnsActiveBar = page.locator('[data-slot="dns-logs-table"] [data-slot="active-filter-bar"]');
  await dnsActiveBar.filter({ hasText: "blocked.example" }).waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

export async function checkMetricAvailability(page, baseUrl) {
  const connWorkbench = page.locator('[data-slot="connections-workbench"]');
  const dnsWorkbench = page.locator('[data-slot="dns-logs-workbench"]');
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
  await checkDefaultChart(dnsWorkbench, "dns-summary-charts", '[data-slot="dns-dual-stage"]');
}

async function checkHistoryIpDrilldown(page, baseUrl, copy, isMobile) {
  const workbench = page.locator('[data-slot="connections-workbench"]');
  const toolbar = workbench.locator('[data-slot="workbench-bar"]');
  const label = `${copy.connections.ip.history} · ${copy.connections.history.ranges["6h"]}`;
  await page.goto(`${baseUrl}/#/insights/connections?tab=ip`);
  for (const field of ["src", "dst"]) {
    const historyIp = page.waitForResponse((response) =>
      new URL(response.url()).pathname === `/api/v1/metrics/connections/history/${field}_ip_stats` && response.ok(),
    );
    if (field === "src") {
      await toolbar.getByRole("button", { name: new RegExp(copy.connections.ip.scopeLabel) }).click();
      await page.getByRole("option", { name: label, exact: true }).click();
    } else {
      await toolbar.getByRole("button", { name: new RegExp(copy.connections.ip.directionLabel) }).click();
      await page.getByRole("option", { name: copy.connections.ip.destination, exact: true }).click();
    }
    const ipQuery = new URL((await historyIp).url()).searchParams;
    const ipView = workbench.locator('[data-slot="connections-ip-view"]');
    const firstRank = ipView.locator(isMobile ? '[data-slot="data-list"] li' : "tbody tr[data-row-id]").first();
    const ip = (await firstRank.locator('[data-slot="copy-chip"]').first().innerText()).trim();
    const historyConnections = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/api/v1/metrics/connections/history" && response.ok(),
    );
    await firstRank.getByRole("button", { name: copy.connections.ip.filterConnections }).click();
    const filteredQuery = new URL((await historyConnections).url()).searchParams;
    assert.equal(filteredQuery.get("start_time"), ipQuery.get("start_time"));
    assert.equal(filteredQuery.get("end_time"), ipQuery.get("end_time"));
    const params = new URLSearchParams(new URL(page.url()).hash.split("?")[1]);
    assert.equal(params.get("tab"), "history");
    assert.equal(params.get("range"), "6h");
    assert.equal(params.get("end"), ipQuery.get("end_time"));
    assert.equal(filteredQuery.get(`${field}_ip`), params.get(field));
    assert.equal(params.get(field), ip);
    assert.equal(filteredQuery.get(`${field === "src" ? "dst" : "src"}_ip`), null);
    await workbench.locator('[data-slot="connections-history-view"] [data-slot="active-filter-bar"]').filter({ hasText: params.get(field) }).waitFor();
    console.log(`History IP ${field} ${params.get(field)} retained [${ipQuery.get("start_time")}, ${ipQuery.get("end_time")}]`);
    await page.goBack();
    await ipView.waitFor();
  }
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
      const pause = page.locator('[data-action="pause-dns-live"]');
      await pause.click();
      assert.equal(await pause.innerText(), copy.collection.resumeLive);
      await expectPaused("Manual pause did not stop log polling");
      await pause.click();
      assert.equal(await pause.innerText(), copy.collection.pauseLive);
      await expectPoll();

      if (!isMobile) {
        await row.hover();
        await expectPaused("DNS logs polled while the mouse was over a row");
        await page.mouse.move(0, 0);
        await expectPoll();
      }

      await (isMobile ? row : row.locator("td").nth(3)).click();
      const dialog = page.locator('[data-slot="dialog"]');
      await dialog.waitFor();
      await expectPaused("DNS logs polled while the detail dialog was open");
      await dialog.getByRole("button", { name: copy.dnsLogs.detail.close, exact: true }).first().click();
      await dialog.waitFor({ state: "hidden" });
      await row.and(page.locator(":focus")).waitFor();
      await page.mouse.move(0, 0);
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
