/* global document, getComputedStyle, window, XMLHttpRequest */
import assert from "node:assert/strict";
import { inspectPageInvariants } from "./invariants.mjs";

const rowMenuTrigger = '[data-slot="row-action-menu"] > button[aria-haspopup="menu"]:visible';
const sharedSwitch = '[data-slot="switch"][role="switch"]:visible';

async function checkLedgerRows(rows, { hasSwitch = true } = {}) {
  await rows.first().waitFor();
  const count = await rows.count();
  const page = rows.page();
  assert.equal(await rows.filter({ has: page.locator(rowMenuTrigger) }).count(), count,
    "Each ledger row needs a visible RowActionMenu");
  if (hasSwitch) {
    assert.equal(await rows.filter({ has: page.locator(sharedSwitch) }).count(), count,
      "Each rule row needs a visible Switch");
  }
}

async function checkDialogLayout(dialog, viewport) {
  const bounds = await dialog.evaluate(async (element) => {
    await Promise.allSettled(element.getAnimations().map((animation) => animation.finished));
    return element.getBoundingClientRect().toJSON();
  });
  assert.ok(
    bounds.left >= -2 && bounds.top >= -2 && bounds.right <= viewport.width + 2 && bounds.bottom <= viewport.height + 2,
    `Dialog is clipped by the viewport: ${JSON.stringify(bounds)}`,
  );
  assert.deepEqual(await inspectPageInvariants(dialog.page(), viewport), []);
}

async function checkDnsFlow(page, baseUrl, viewport, copy) {
  await page.goto(`${baseUrl}/#/network/dns`);
  const rows = page.locator('[data-slot="dns-rule-step"]');
  await checkLedgerRows(rows);
  if (viewport.width >= 1024) {
    const lastRule = rows.last().locator('[data-action="inspect-dns-rule"]');
    await lastRule.click();
    const dock = page.locator('[data-slot="workspace-inspector"] aside');
    await dock.waitFor();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const nav = await page.locator('[data-slot="section-subnav-sticky"]').boundingBox();
    const panel = await dock.boundingBox();
    assert.ok(panel.y >= nav.y + nav.height - 1 && panel.y + panel.height <= viewport.height + 1,
      `DNS inspector must stay visible at the bottom of the rules: ${JSON.stringify(panel)}`);
    await dock.getByRole("button", { name: copy.networkDns.workbench.closeInspector, exact: true }).click();
  }
  await page.getByRole("button", { name: copy.networkDns.cache.title, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: copy.networkDns.cache.title, exact: true });
  const trigger = dialog.locator('[data-slot="select-menu"] > button[aria-haspopup="listbox"]');
  await trigger.click();

  const target = await trigger.getAttribute("popovertarget");
  const popover = dialog.locator(`[id="${target}"][data-control-popover]:popover-open`);
  await popover.getByRole("option").first().waitFor();
  if (viewport.width === 390) {
    const position = await trigger.evaluate((button) => {
      const panel = document.getElementById(button.getAttribute("popovertarget"));
      const anchor = button.getBoundingClientRect();
      const menu = panel.getBoundingClientRect();
      // The field starts at the trigger's left edge with a 6px gap on either side.
      const gap = panel.dataset.side === "top" ? anchor.top - menu.bottom : menu.top - anchor.bottom;
      return { x: menu.left, y: menu.top, horizontalError: Math.abs(menu.left - anchor.left), gap };
    });
    assert.ok(position.x > 0 && position.y > 0, `DNS cache popover jumped to the origin: ${JSON.stringify(position)}`);
    assert.ok(position.horizontalError <= 4 && Math.abs(position.gap - 6) <= 4,
      `DNS cache popover lost its anchor: ${JSON.stringify(position)}`);
  }
  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "hidden" });
  await trigger.and(dialog.locator(":focus")).waitFor();
  await checkDialogLayout(dialog, viewport);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

function workbenchScale(bar) {
  return bar.evaluate((element) => Number.parseFloat(getComputedStyle(element.ownerDocument.documentElement).fontSize) / 16);
}

async function checkNetworkLedgerRhythm(page, rows, viewport) {
  const bar = page.locator('[data-slot="workbench-bar"]');
  await bar.waitFor();
  if (viewport.width >= 1024) {
    const scale = await workbenchScale(bar);
    const heading = await page.locator('[data-ledger-header]:visible').boundingBox();
    const first = await rows.first().boundingBox();
    assert.ok(heading.height >= 36 * scale, "Ledger headings need a distinct readable row");
    assert.ok(first.y >= heading.y + heading.height - 2, "The first result follows the heading");
    assert.ok(first.height >= 52 * scale, "Two-line rows need enough height");

  }
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

async function checkGeoFlow(page, baseUrl, viewport, copy) {
  await page.goto(`${baseUrl}/#/network/geo`);
  const rows = page.locator('[data-slot="geo-source-card"]');
  await checkLedgerRows(rows, { hasSwitch: false });
  await checkNetworkLedgerRhythm(page, rows, viewport);

  const source = "custom-domains";
  const row = rows.and(page.locator(`[data-source-name="${source}"]`));
  assert.ok(await rows.count() > 1, "The Geo catalog needs multiple sources to exercise filtering");
  const search = page.locator("#geo-catalog-search");
  await page.keyboard.press("/");
  await search.and(page.locator(":focus")).waitFor();
  await search.fill(source);
  await rows.and(page.locator(`:not([data-source-name="${source}"])`)).first().waitFor({ state: "hidden" });
  await row.waitFor();

  await row.locator(rowMenuTrigger).click();
  const menu = page.getByRole("menu", { name: copy.geo.catalog.columns.actions });
  await menu.getByRole("menuitem", { name: copy.geo.card.actions.deleteTooltip }).waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });

  await row.locator('[data-action="edit-source"]').click();
  const dialog = page.getByRole("dialog", { name: copy.geo.editor.editSiteTitle, exact: true });
  const nameInput = dialog.locator("#geo-source-name");
  assert.equal(await nameInput.inputValue(), source);
  await dialog.locator(sharedSwitch).first().waitFor();
  await checkDialogLayout(dialog, viewport);
  await nameInput.fill("geosite-routing");
  await dialog.locator('[data-action="save-geo-source"]').click();
  const conflict = dialog.locator("#geo-source-name-error");
  await conflict.waitFor();
  assert.equal(await conflict.innerText(), copy.geo.errors.conflict);
  assert.equal(await nameInput.inputValue(), "geosite-routing");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  const probe = page.locator('[data-slot="geo-probe-bar"]');
  assert.equal(await probe.count(), 0);
  await page.getByRole("button", { name: copy.geo.probe.title, exact: true }).click();
  await probe.locator("#geo-probe-input").fill("video.example.com");
  await probe.locator('[data-action="geo-probe-submit"]').click();
  const chip = probe.locator('[data-slot="geo-hit-chip"]').first();
  await chip.click();
  const catalog = page.getByRole("dialog").and(page.locator('[data-slot="dialog"]'));
  await catalog.locator('[data-slot="geo-key-catalog-modal"]').waitFor();
  await checkDialogLayout(catalog, viewport);
  await page.keyboard.press("Escape");
  await catalog.waitFor({ state: "hidden" });
  await rows.and(page.locator('[data-matched="true"]')).first().waitFor();
}

async function checkSecurityFlow(page, baseUrl, viewport, copy) {
  await page.goto(`${baseUrl}/#/network/security`);
  const rows = page.locator('[data-slot="security-workbench"] [data-ledger-row]');
  await checkLedgerRows(rows);
  await checkNetworkLedgerRhythm(page, rows, viewport);
  if (viewport.width >= 1024) {
    const columns = (locator) => locator.evaluate((row) => getComputedStyle(row).gridTemplateColumns);
    assert.equal(await columns(rows.first()), await columns(page.locator('[data-slot="security-workbench"] [data-ledger-header]')));
  }

  const create = page.locator('[data-action="primary-add-security"]');
  await create.click();
  const choices = page.getByRole("menu", { name: copy.networkSecurity.addRule, exact: true });
  await choices.waitFor();
  assert.deepEqual((await choices.getByRole("menuitem").allTextContents()).filter(Boolean), [
    copy.networkSecurity.stage.natV4Label, copy.networkSecurity.stage.natV6Label, copy.networkSecurity.stage.blacklistLabel,
  ]);
  await choices.getByRole("menuitem", { name: copy.networkSecurity.stage.natV6Label, exact: true }).click();
  const newV6 = page.getByRole("dialog", { name: copy.networkSecurity.editor.createNat6Title, exact: true });
  await newV6.waitFor();
  await checkDialogLayout(newV6, viewport);
  await page.keyboard.press("Escape");
  await newV6.waitFor({ state: "hidden" });
  await create.click();
  await choices.getByRole("menuitem", { name: copy.networkSecurity.stage.blacklistLabel, exact: true }).click();
  const blacklist = page.getByRole("dialog", { name: copy.networkSecurity.editor.createBlacklistTitle, exact: true });
  assert.equal(await blacklist.getByRole("switch", { name: copy.networkSecurity.editor.geoInverseLabel, exact: true }).isDisabled(), true);
  await blacklist.getByText(copy.networkSecurity.editor.geoInverseUnsupported, { exact: true }).waitFor();
  const geoTrigger = blacklist.getByRole("button", { name: copy.networkSecurity.editor.geoSourcePlaceholder });
  await geoTrigger.click();
  const geoOptions = blacklist.locator('[data-control-popover]:popover-open');
  await geoOptions.getByRole("combobox").waitFor();
  await page.keyboard.press("Escape");
  await geoOptions.waitFor({ state: "hidden" });
  await checkDialogLayout(blacklist, viewport);
  await page.keyboard.press("Escape");
  await blacklist.waitFor({ state: "hidden" });

  const scope = page.locator('[data-slot="scope-picker"] [aria-haspopup="listbox"]');
  await scope.click();
  const targetPicker = page.locator('[data-control-popover]:popover-open');
  await targetPicker.getByRole("combobox").waitFor();
  await page.keyboard.press("Escape");
  const quick = page.locator('[data-slot="security-quick-filters"]');
  const risk = quick.getByRole("button", { name: new RegExp(`^${copy.networkSecurity.quick.port.risk}`) });
  await risk.click();
  await rows.and(page.locator('[data-port-mode="all"]')).first().waitFor();
  assert.ok(await rows.count() > 0);
  assert.equal(await rows.count(), await rows.and(page.locator('[data-port-mode="all"]')).count());
  await quick.getByRole("button", { name: copy.networkSecurity.search.clearFilters }).click();
  const views = page.locator('[data-slot="workbench-view-tabs"]');
  await views.getByRole("button", { name: new RegExp(`^${copy.networkSecurity.tabs.blacklist}`) }).click();
  await scope.waitFor({ state: "hidden" });
  await views.getByRole("button", { name: new RegExp(`^${copy.networkSecurity.tabs.nat4}`) }).click();

  const row = page.locator('[data-slot="nat-v4-card"]').first();
  const name = await row.getByRole("heading").innerText();
  await page.getByRole("radio", { name: copy.networkSecurity.layout.grouped, exact: true }).click();
  const group = page.locator('[data-slot="security-device-group"]').first();
  const groupToggle = group.getByRole("button", { expanded: true }).first();
  const groupRows = group.locator("[data-ledger-row]");
  await groupRows.first().waitFor();
  await groupToggle.click();
  await groupRows.first().waitFor({ state: "hidden" });
  await group.getByRole("button", { expanded: false }).first().click();
  await groupRows.first().waitFor();
  await page.getByRole("radio", { name: copy.networkSecurity.layout.list, exact: true }).click();

  await row.locator('[data-action="edit-security-rule"]').click();

  const dialog = page.getByRole("dialog", { name: copy.networkSecurity.editor.editNat4Title, exact: true });
  const remark = dialog.getByRole("textbox", { name: copy.networkSecurity.editor.remarkLabel });
  assert.equal(await remark.inputValue(), name);
  await dialog.getByRole("button", { name: copy.networkSecurity.editor.save, exact: true }).waitFor();
  await checkDialogLayout(dialog, viewport);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  await views.getByRole("button", { name: new RegExp(`^${copy.networkSecurity.tabs.nat6}`) }).click();
  await page.getByRole("radio", { name: copy.networkSecurity.layout.grouped, exact: true }).click();
  const shared = copy.networkSecurity.conduit.sharedTargets.replace("{{count}}", "2");
  const sharedRule = page.locator('[data-slot="nat-v6-card"]').filter({ hasText: shared }).first();
  await sharedRule.getByText(shared, { exact: true }).waitFor();
  await sharedRule.locator(rowMenuTrigger).click();
  await page.getByRole("menuitem", { name: copy.networkSecurity.common.delete, exact: true }).click();
  const deletion = page.getByRole("dialog", { name: copy.networkSecurity.confirmDelete.nat6Title, exact: true });
  await deletion.getByText(copy.networkSecurity.confirmDelete.affectedTargets, { exact: true }).waitFor();
  const names = await deletion.getByRole("listitem").allTextContents();
  assert.equal(new Set(names.filter(Boolean)).size, 2);
  await page.keyboard.press("Escape");
  await deletion.waitFor({ state: "hidden" });
}

export async function checkNetworkFlows(page, baseUrl, viewport, copy) {
  await checkDnsFlow(page, baseUrl, viewport, copy);
  await checkGeoFlow(page, baseUrl, viewport, copy);
  await checkSecurityFlow(page, baseUrl, viewport, copy);
}

async function checkImpactDisplacement(page, control) {
  const preview = page.locator('[data-slot="topology-impact-preview"]:popover-open');
  await control.scrollIntoViewIfNeeded();
  const before = await control.boundingBox();
  const displacement = (after) => Math.max(Math.abs(before.x - after.x), Math.abs(before.y - after.y));
  await control.hover();
  await preview.waitFor();
  const hover = displacement(await control.boundingBox());
  await page.mouse.move(0, 0);
  await preview.waitFor({ state: "hidden" });
  await control.evaluate((element) => element.focus({ preventScroll: true }));
  await preview.waitFor();
  const focus = displacement(await control.boundingBox());
  await control.evaluate((element) => element.blur());
  assert.deepEqual({ hover, focus }, { hover: 0, focus: 0 }, "Impact preview moved its trigger");
}

async function checkTopologyEditors(page, inspector, bar, viewport, copy) {
  const closeDialog = async (dialog) => {
    await checkDialogLayout(dialog, viewport);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  };

  await bar.getByRole("button", { name: copy.actions.newWan, exact: true }).click();
  const wan = page.getByRole("dialog", { name: copy.modals.wanCreateTitle, exact: true });
  const carrier = wan.getByRole("button", { name: copy.modals.wanAttachLabel });
  await carrier.click();
  const options = wan.locator('[data-control-popover]:popover-open');
  await options.getByRole("combobox").waitFor();
  await page.keyboard.press("Escape");
  await options.waitFor({ state: "hidden" });
  await closeDialog(wan);

  await bar.getByRole("button", { name: copy.actions.newLan, exact: true }).click();
  const lan = page.getByRole("dialog", { name: copy.modals.lanCreateTitle, exact: true });
  await lan.locator(sharedSwitch).first().waitFor();
  await closeDialog(lan);

  await bar.getByRole("button", { name: copy.actions.more, exact: true }).click();
  await page.getByRole("menuitem", { name: copy.actions.createVlan, exact: true }).click();
  const vlan = page.getByRole("dialog", { name: copy.modals.vlanCreateTitle, exact: true });
  const vid = vlan.getByRole("spinbutton", { name: copy.modals.vlanIdLabel, exact: true });
  await vid.fill("4095");
  await vlan.getByRole("button", { name: copy.actions.createVlan, exact: true }).click();
  await vlan.getByText(copy.validation.vidRange, { exact: true }).waitFor();
  assert.equal(await vid.inputValue(), "4095");
  await closeDialog(vlan);

  const manageLabel = copy.actions.manage;
  await page.locator('[data-slot="unmanaged-tray"]')
    .getByRole("button", { name: manageLabel, exact: true }).first().click();
  const manage = page.getByRole("dialog").filter({ has: page.getByRole("radiogroup", { name: copy.modals.manageZoneLabel }) });
  await closeDialog(manage);
  if (await inspector.isVisible()) await inspector.getByRole("button", { name: copy.actions.close, exact: true }).click();
}

export async function checkTopologyWorkbench(page, baseUrl, viewport, copy) {
  const c = copy.networkTopology;
  await page.goto(`${baseUrl}/#/network/topology?wan=wan-fiber-1`);
  const canvas = page.locator('[data-slot="logical-topology-canvas"]');
  const bar = page.locator('[data-slot="workbench-bar"]');
  const inspector = viewport.width >= 1024
    ? page.locator('[data-slot="topology-docked-inspector"]')
    : page.getByRole("dialog").and(page.locator('[data-slot="drawer"]'));
  await inspector.getByRole("heading", { name: "Primary Fiber", exact: true }).waitFor();
  await inspector.locator('[data-slot="topology-inspector-management"]').waitFor();
  assert.equal(await bar.locator('[data-slot="caller-identity"]').count(), 0);
  await canvas.locator('[data-slot="topology-legend"] [data-slot="caller-identity"]').waitFor({ state: "attached" });
  const close = inspector.getByRole("button", { name: c.actions.close, exact: true });
  if (viewport.width >= 1024) {
    const scale = await workbenchScale(bar);
    assert.equal(await page.getByRole("dialog").count(), 0);
    const [canvasBounds, inspectorBounds] = await Promise.all([canvas.boundingBox(), inspector.boundingBox()]);
    assert.ok(canvasBounds.x + canvasBounds.width <= inspectorBounds.x);
    assert.ok(inspectorBounds.width >= 288 * scale && inspectorBounds.width <= 384 * scale);
    assert.equal(await inspector.evaluate((element) => getComputedStyle(element).backdropFilter), "none");
    assert.equal(await page.locator(".glass-veil:visible").count(), 0);
    const remove = inspector.getByRole("button", { name: c.inspector.deleteWan, exact: true });
    await checkImpactDisplacement(page, remove);
    await remove.click();
    await page.getByRole("dialog").waitFor();
    assert.ok(await page.locator(".glass-veil:visible").count() > 0);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  } else {
    const bounds = await inspector.boundingBox();
    assert.ok(Math.abs(bounds.y + bounds.height - viewport.height) < 2);
  }
  await close.click();
  await inspector.waitFor({ state: "hidden" });
  await page.waitForURL("**/#/network/topology");

  const managementPath = canvas.locator('[data-action="locate-management-path"]');
  if (await managementPath.count()) {
    await managementPath.click();
    assert.equal(await managementPath.getAttribute("aria-pressed"), "true");
    await managementPath.click();
    assert.equal(await managementPath.getAttribute("aria-pressed"), "false");
  }
  await page.goto(`${baseUrl}/#/network/topology?iface=eth0.35`);
  await inspector.getByRole("heading", { name: "eth0.35", exact: true }).waitFor();
  if (viewport.width >= 1024) {
    const disable = inspector.locator('button[data-impact-action="disable"]');
    const unmanage = inspector.locator('button[data-impact-action="unmanage"]');
    const remove = inspector.locator('button[data-impact-action="delete-vlan"]');
    const zone = inspector.locator('[data-impact-action="change-zone"]').getByRole("radio").first();
    for (const control of [disable, unmanage, remove, zone]) await checkImpactDisplacement(page, control);
  }
  await close.click();
  await inspector.waitFor({ state: "hidden" });

  if (viewport.width === 1920) {
    await page.goto(`${baseUrl}/#/network/topology?iface=br0`);
    await inspector.getByRole("heading", { name: "br0", exact: true }).waitFor();
    await checkImpactDisplacement(page, inspector.locator('button[data-impact-action="delete-bridge"]'));
    await close.click();
    await inspector.waitFor({ state: "hidden" });
  }

  await bar.getByRole("button", { name: c.actions.more, exact: true }).click();
  await page.getByRole("menuitem", { name: c.kpi.unmanagedCandidates, exact: true }).click();
  await page.locator('[data-slot="unmanaged-tray"]:focus').waitFor();
  if ([390, 1024].includes(viewport.width)) await checkTopologyEditors(page, inspector, bar, viewport, c);
  if (viewport.width === 1920) {
    const grid = page.locator('[data-slot="physical-port-grid"]');
    const columns = await grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
    assert.equal(columns, 6);
    assert.equal(await grid.locator('[data-slot="faceplate-port"]').count(), 6);
    const tops = await grid.locator('[data-slot="faceplate-port"]').evaluateAll((ports) =>
      ports.map((port) => port.getBoundingClientRect().top));
    assert.ok(tops.every((top) => top === tops[0]), "The six physical ports share one row");

    await grid.locator('button[data-port-name="eth4"]').click();
    const inspector = page.locator('[data-slot="topology-docked-inspector"]');
    const membership = inspector.getByRole("radiogroup", { name: "Office VLAN 20", exact: true });
    await membership.getByRole("radio", { name: c.inspector.memberOff, exact: true }).click();
    await inspector.getByRole("button", { name: c.actions.applyMembers, exact: true }).click();
    const confirmation = page.getByRole("dialog");
    await confirmation.getByRole("button", { name: c.confirm.confirmAction, exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await confirmation.waitFor({ state: "hidden" });
    await inspector.getByRole("button", { name: c.actions.close, exact: true }).click();
  }
  await bar.getByRole("button", { name: c.modes.ipv6PdShort, exact: true }).click();
  const matrices = page.locator('[data-slot="pd-prefix-matrix"]');
  await matrices.first().waitFor();
  const counts = await matrices.evaluateAll((grids) => grids.map((grid) =>
    grid.querySelectorAll('[data-slot="pd-cell"]').length).sort((a, b) => a - b));
  assert.deepEqual(counts, [16, 256]);
  await page.locator('[data-slot="pd-observed-subnets"]').first().waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

function assertFlowPath(page) {
  assert.equal(new URL(page.url()).hash.split("?")[0], "#/network/flows");
}

const flowPanelRoot = (page) => page.locator('[data-slot="flow-panel"][data-flow-view]');

async function closeFlowPanel(page, copy) {
  await flowPanelRoot(page).getByRole("button", { name: copy.inspector.dismiss, exact: true }).click();
  await page.locator('[data-slot="flow-panel"]').waitFor({ state: "detached" });
}

async function checkFlowPanelEdges(page) {
  const geometry = await page.evaluate(async () => {
    const wrapper = document.querySelector("[data-flows-open]");
    const panel = document.querySelector('[data-slot="flow-panel"]');
    const card = document.querySelector('[data-slot="workspace-card"]');
    await Promise.allSettled([...wrapper.getAnimations(), ...panel.getAnimations()].map((animation) => animation.finished));
    const panelBox = panel.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    const actions = Array.from(document.querySelectorAll('[data-slot="flow-card-grid"] [data-slot="flow-actions"]'));
    const aligned = actions.every((action) => {
      const box = action.getBoundingClientRect();
      const parent = action.closest("article").getBoundingClientRect();
      return action.scrollWidth <= action.clientWidth + 1 && box.bottom <= parent.bottom &&
        actions.every((peer) => peer.closest("article").getBoundingClientRect().top !== parent.top ||
          peer.getBoundingClientRect().top === box.top);
    });
    return { aligned, offset: cardBox.top + window.scrollY - panelBox.top, gap: panelBox.left - cardBox.right,
      margin: window.innerWidth - panelBox.right, expected: parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5 };
  });
  assert.equal(geometry.offset, 0);
  assert.equal(geometry.gap, 16);
  assert.equal(geometry.margin, geometry.expected);
  assert.equal(geometry.aligned, true, "Card footers must share a baseline and fit their card");
}

async function checkVerdictCancellation(probe, copy) {
  const page = probe.page();
  const first = "203.0.113.99";
  const second = "203.0.113.97";
  await page.evaluate((first) => {
    const send = XMLHttpRequest.prototype.send;
    window.vistaVerdictRequest = { started: false, aborted: false, deliver: null };
    XMLHttpRequest.prototype.send = function (body) {
      if (typeof body === "string" && body.includes(`"dst_ips":["${first}"]`)) {
        const reading = window.vistaVerdictRequest;
        const abort = this.abort;
        const loaded = this.onloadend;
        reading.started = true;
        this.abort = () => {
          reading.aborted = true;
          abort.call(this);
        };
        this.onloadend = (event) => { reading.deliver = () => loaded.call(this, event); };
      }
      return send.call(this, body);
    };
  }, first);

  const field = probe.getByRole("textbox", { name: copy.probe.dstIpLabel });
  const run = probe.locator('[data-action="run-flow-verdict"]');
  await field.fill(first);
  await probe.getByText(copy.probe.inputChanged, { exact: true }).waitFor();
  assert.equal(await probe.locator('[data-action="inspect-verdict"]').count(), 0);
  await run.click();
  await page.waitForFunction(() => window.vistaVerdictRequest.started);
  await field.fill(second);
  await page.waitForFunction(() => window.vistaVerdictRequest.aborted);
  await probe.getByRole("spinbutton", { name: copy.probe.srcPortPlaceholder }).fill("4242");
  await probe.getByRole("spinbutton", { name: copy.probe.dstPortPlaceholder, exact: true }).fill("443");
  const request = page.waitForRequest((req) => req.url().includes("/trace/verdict") && req.postDataJSON()?.dst_ips?.includes(second));
  await run.click();
  assert.equal((await request).postDataJSON().src_port, 4242);
  const address = probe.getByRole("button", { name: new RegExp(copy.ui.address) });
  await address.getByText(`IPv4 · ${second}`, { exact: true }).waitFor();
  await page.evaluate(() => window.vistaVerdictRequest.deliver?.());
  assert.match(await address.innerText(), new RegExp(second));

  await probe.getByRole("button", { name: copy.ui.viewExit, exact: true }).waitFor();
  await page.getByRole("button", { name: copy.refresh, exact: true }).click();
  await probe.getByText(copy.ui.updated, { exact: true }).waitFor();
  assert.equal(await probe.getByRole("button", { name: copy.ui.viewExit, exact: true }).count(), 0);
  assert.equal(await probe.getByRole("button", { name: copy.lanes.addDstRule, exact: true }).count(), 0);
  await probe.getByRole("button", { name: copy.probe.clear, exact: true }).click();
  await probe.locator('[data-slot="flow-verdict-banner"]').waitFor({ state: "hidden" });

  await probe.getByRole("button", { name: new RegExp(copy.probe.protocolLabel) }).click();
  await page.getByRole("option", { name: copy.probe.protoAny, exact: true }).click();
  for (const name of [copy.probe.srcPortPlaceholder, copy.probe.dstPortPlaceholder]) {
    assert.equal(await probe.getByRole("spinbutton", { name, exact: true }).isDisabled(), true);
  }
  const unspecified = page.waitForRequest((req) => req.url().includes("/trace/verdict"));
  await run.click();
  const body = (await unspecified).postDataJSON();
  assert.equal("src_port" in body || "dst_port" in body, false);
}

export async function checkFlowWorkbench(page, baseUrl, viewport, copy) {
  const c = copy.networkFlows;
  await page.goto(`${baseUrl}/#/network/flows`);
  await page.locator('[data-slot="flows-workbench"] [data-ledger-row]').first().waitFor();
  const flow = (id) => page.locator(`[data-slot="flow-ledger-row"][data-flow-id="${id}"]`);
  const search = page.getByRole("searchbox", { name: c.filters.search });
  await page.keyboard.press("/");
  await search.and(page.locator(":focus")).waitFor();
  await search.fill("Media Stream");
  await flow(104).waitFor({ state: "hidden" });
  await flow(102).waitFor();
  await search.clear();
  await flow(104).waitFor();
  const filterTrigger = page.locator('[data-action="open-flow-filters"]');
  const filterScope = page.locator('[data-slot="workbench-popover"]:popover-open');
  await filterTrigger.click();
  await filterScope.getByRole("button", { name: new RegExp(c.filters.action) }).click();
  await filterScope.getByRole("option", { name: c.lanes.markDrop, exact: true }).click();
  await page.keyboard.press("Escape");
  await filterScope.waitFor({ state: "hidden" });
  await flow(106).waitFor();
  await flow(102).waitFor({ state: "hidden" });
  await search.fill("Media Stream");
  await page.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: c.filters.clear, exact: true }).click();
  assert.equal(await search.inputValue(), "Media Stream");
  await flow(102).waitFor();
  await search.clear();
  const collapsed = await flow(102).boundingBox();
  assert.ok(collapsed.height >= 110 && collapsed.height <= (viewport.width < 768 ? 240 : 200));
  assert.equal(await page.locator('[data-slot="workspace-inspector"]').count(), 0);
  const link = flow(102).locator('[data-target-flow-id="104"]');
  assert.match(await link.innerText(), /Work & Dev/);
  assert.doesNotMatch(await link.innerText(), /#104/);
  await link.focus();
  await flow(104).locator('[data-action="inspect-exit"][data-highlighted="true"]').waitFor();
  assert.equal(await flow(104).locator('[data-highlighted="true"]').count(), 1, "Only the target exit should light up");
  assert.equal((await flow(102).boundingBox()).height, collapsed.height);
  await link.click();
  await flowPanelRoot(page).locator('[data-flow-tab="priority"] [data-target-flow-id="104"]').first().waitFor();
  if (viewport.width >= 1024) {
    await checkFlowPanelEdges(page);
    const shell = await flowPanelRoot(page).elementHandle();
    const fromCard = async (id, action, view) => {
      const control = flow(id).locator(`[data-action="${action}"]`);
      const panel = await flowPanelRoot(page).boundingBox();
      const box = await control.boundingBox();
      assert.ok(box.x + box.width <= panel.x, "The open panel must not cover the next route control");
      await control.click();
      await page.locator(`[data-slot="flow-panel"][data-flow-view="${view}"]`).waitFor();
      assert.equal(await shell.evaluate((node) => node.isConnected), true, "Changing Smart Routes must keep the same shell");
    };
    await fromCard(104, "inspect-dns", "rules");
    await flowPanelRoot(page).locator('[data-flow-tab="dns"]').waitFor();
    await flowPanelRoot(page).getByRole("heading", { name: "Work & Dev", exact: true }).waitFor();
    await fromCard(102, "inspect-destination", "rules");
    await flowPanelRoot(page).locator('[data-flow-tab="destination"]').waitFor();
    await fromCard(104, "inspect-exit", "exit");
    await flowPanelRoot(page).locator('[data-action="inspect-exit-redirects"]').click();
    await flowPanelRoot(page).locator('[data-flow-tab="priority"] [data-target-flow-id="104"]').first().waitFor();
    await flowPanelRoot(page).getByText("Media Stream", { exact: true }).first().waitFor();
    await page.keyboard.press("Escape");
    await flowPanelRoot(page).locator('[data-action="inspect-exit-redirects"]:focus').waitFor();
    await fromCard(102, "probe-flow", "probe");
    await fromCard(104, "edit-flow", "config");
    await flowPanelRoot(page).getByRole("heading", { name: /104/ }).waitFor();
    await shell.dispose();
  }
  await closeFlowPanel(page, c);
  const tabs = page.locator('[data-slot="workbench-bar"] [data-slot="workbench-view-tabs"]');
  await tabs.getByText(c.ui.redirects, { exact: true }).click();
  const table = page.locator('[data-slot="flow-redirects"]');
  const header = viewport.width < 768 ? table.getByRole("radio", { name: "Work & Dev", exact: true })
    : table.locator('[data-redirect-column="104"]');
  assert.match(await header.innerText(), /Work & Dev/);
  await header.click();
  assert.equal(await header.getAttribute(viewport.width < 768 ? "aria-checked" : "aria-pressed"), "true");
  await table.locator('[data-flow-id="102"] [data-redirect-target="104"]').click();
  await flowPanelRoot(page).locator('[data-flow-tab="priority"]').waitFor();
  await closeFlowPanel(page, c);
  if (viewport.width === 1366) {
    await table.locator('[data-flow-id="106"] [data-redirect-target="104"]').click();
    const editor = flowPanelRoot(page);
    await editor.getByRole("button", { name: c.dstModal.targetFlowId }).getByText("Work & Dev", { exact: true }).waitFor();
    const field = editor.getByRole("textbox", { name: copy.networkDns.ruleModal.name, exact: true });
    await field.fill("Draft with a redirect");
    await editor.getByRole("button", { name: c.ui.viewExit }).click();
    await editor.locator('[data-family="ipv4"]').first().waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await field.inputValue(), "Draft with a redirect");

    await page.evaluate(() => {
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (body) {
        if (typeof body === "string" && body.includes('"name":"Draft with a redirect"')) {
          XMLHttpRequest.prototype.send = send;
          const loaded = this.onloadend;
          this.onloadend = (event) => { window.vistaFinishDnsSave = () => loaded.call(this, event); };
        }
        return send.call(this, body);
      };
    });
    await editor.locator('[data-action="submit-dns-rule"]').click();
    await page.waitForFunction(() => typeof window.vistaFinishDnsSave === "function");
    assert.equal(await field.isDisabled(), true);
    assert.equal(await editor.getByRole("spinbutton", { name: copy.networkDns.ruleModal.index }).isDisabled(), true);
    assert.equal(await editor.getByRole("button", { name: new RegExp(`^${c.dstModal.flowId} ·`) }).isDisabled(), true);
    assert.equal(await editor.getByRole("button", { name: c.dstModal.targetFlowId }).isDisabled(), true);
    await editor.getByRole("button", { name: c.ui.viewExit }).click();
    await page.evaluate(() => window.vistaFinishDnsSave());
    await page.getByText(copy.networkDns.ruleModal.createdToast.replace("{{name}}", "Draft with a redirect"), { exact: true }).waitFor();
    await editor.and(page.locator('[data-flow-view="exit"]')).waitFor();
    await page.keyboard.press("Escape");
    await editor.getByRole("heading", { name: copy.networkDns.ruleModal.editTitle }).waitFor();
    assert.equal(await field.inputValue(), "Draft with a redirect");
    await closeFlowPanel(page, c);
  }
  await tabs.getByText(c.lanes.sectionTitle, { exact: true }).click();
  const ipTrigger = flow(102).locator('[data-action="inspect-destination"]');
  if (viewport.width < 640) assert.ok((await ipTrigger.boundingBox()).height >= 44);
  await ipTrigger.click();
  const inspector = flowPanelRoot(page);
  const rows = inspector.locator('[data-slot="dst-ip-rule-row"]');
  await checkLedgerRows(rows);
  await checkDialogLayout(inspector, viewport);
  const bounds = await inspector.boundingBox();
  if (viewport.width >= 1024) {
    assert.ok(bounds.width >= 520 && bounds.width <= 620);
    await checkFlowPanelEdges(page);
    assert.equal(await page.locator('[data-slot="dialog-overlay"]').count(), 0);
  }
  if (viewport.width < 1024) assert.ok(bounds.height >= viewport.height * .82);
  const edit = rows.filter({ hasText: "RTC Voice" }).locator('[data-action="edit-flow-ip-rule"]');
  await edit.click();
  const remark = inspector.getByRole("textbox", { name: c.dstModal.remark, exact: true });
  await remark.fill("Unsaved draft");
  const exitLink = inspector.getByRole("button", { name: c.ui.viewExit });
  await exitLink.click();
  await inspector.locator('[data-family="ipv4"]').first().waitFor();
  assert.equal(await page.getByRole("dialog").count(), 1);
  await inspector.locator('[data-action="flow-back"]:visible').click();
  assert.equal(await remark.inputValue(), "Unsaved draft");
  await exitLink.and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Escape");
  await edit.and(page.locator(":focus")).waitFor();
  assertFlowPath(page);
  if (viewport.width === 390) {
    const first = rows.first();
    await first.locator(rowMenuTrigger).click();
    await page.getByRole("menuitem", { name: c.lanes.deleteRule, exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await inspector.waitFor();
    const control = first.getByRole("switch");
    const initial = await control.getAttribute("aria-checked");
    await control.click();
    await first.locator(`[role="switch"][aria-checked="${initial === "true" ? "false" : "true"}"]`).waitFor();
    await page.locator('[data-slot="toast"]').getByRole("button", { name: copy.common.undo, exact: true }).click();
    await first.locator(`[role="switch"][aria-checked="${initial}"]`).waitFor();
  }


  await inspector.locator('[data-action="add-flow-ip-rule"]').click();
  const ruleDialog = page.getByRole("dialog", { name: c.dstModal.createTitle, exact: true });
  await ruleDialog.getByText(c.dstModal.sourcesEmpty, { exact: true }).waitFor();
  const usedPorts = c.dstModal.portCountMeta.replace("{{used}}", "1").replace("{{max}}", "32");
  await ruleDialog.locator('[data-slot="flow-port-count"]').getByText(usedPorts, { exact: true }).waitFor();
  await checkDialogLayout(ruleDialog, viewport);
  await page.keyboard.press("Escape");
  await ruleDialog.waitFor({ state: "hidden" });
  await closeFlowPanel(page, c);
  await ipTrigger.and(page.locator(":focus")).waitFor();

  if (viewport.width === 1024) {
    await flow(102).locator('[data-action="edit-flow"]').click();
    const editor = flowPanelRoot(page);
    await editor.getByRole("heading", { name: /Media Stream.*#102/ }).waitFor();
    const draft = editor.getByRole("textbox", { name: c.flowModal.name, exact: true });
    await draft.fill("Editor draft across widths");
    await page.setViewportSize({ width: 1023, height: viewport.height });
    await editor.and(page.locator('[data-flow-sheet="true"]')).waitFor();
    assert.equal(await draft.inputValue(), "Editor draft across widths");
    assert.equal(await editor.getAttribute("aria-modal"), "true");
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflow), "hidden");
    assert.equal(await page.locator('[data-slot="terminal-workspace"]').getAttribute("inert"), "");
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await editor.and(page.locator('[data-flow-sheet="false"]')).waitFor();
    assert.equal(await draft.inputValue(), "Editor draft across widths");
    await draft.fill("Media Stream");
    assert.equal(await editor.getByRole("spinbutton", { name: c.flowModal.flowId, exact: true }).count(), 0);
    await checkFlowPanelEdges(page);
    const cancel = editor.getByRole("button", { name: copy.forms.cancel, exact: true });
    assert.equal((await cancel.boundingBox()).x, (await editor.locator('[data-slot="input-group"]').first().boundingBox()).x);
    assert.equal(await editor.locator('form [data-slot="segmented-control"]').count(), 1);
    assert.equal(await editor.getByRole("textbox", { name: c.flowModal.name, exact: true }).inputValue(), "Media Stream");
    await editor.getByPlaceholder(c.flowModal.qosPlaceholder, { exact: true }).first().waitFor();
    await checkDialogLayout(editor, viewport);
    await page.locator('[data-action="toggle-terminal-header"]').click();
    const dock = page.locator('[data-slot="router-terminal-dock"]');
    const maximize = dock.locator('[data-action="maximize-terminal"]');
    await maximize.click();
    await editor.waitFor({ state: "hidden" });
    assert.equal(await editor.count(), 1, "Maximizing the terminal keeps the editor mounted");
    await maximize.click();
    await editor.waitFor();
    assert.equal(await draft.inputValue(), "Media Stream");
    await page.setViewportSize({ width: viewport.width, height: 650 });
    await editor.and(page.locator('[data-flow-sheet="true"]')).waitFor();
    assert.equal(await draft.inputValue(), "Media Stream");
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await editor.and(page.locator('[data-flow-sheet="false"]')).waitFor();
    assert.equal(await editor.getAttribute("aria-modal"), null);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).overflow), "hidden");
    await dock.locator('[data-action="switch-terminal-edge"]').click();
    await editor.and(page.locator('[data-flow-sheet="true"]')).waitFor();
    await page.locator('[data-slot="dialog-overlay"]').click({ position: { x: 8, y: 8 } });
    await editor.waitFor({ state: "hidden" });
    await dock.locator('[data-action="close-terminal"]').click();
  }

  const probeBar = page.locator('[data-slot="flow-verdict-probe-bar"]');
  await page.getByRole("button", { name: c.workbench.verdictProbe, exact: true }).click();
  await probeBar.getByRole("textbox", { name: c.probe.dstIpLabel }).fill("203.0.113.27, 2001:db8::27");
  await probeBar.locator('[data-action="run-flow-verdict"]').click();
  await probeBar.locator('[data-family="ipv4"] [data-slot="verdict-undetermined-target"]').waitFor();
  await probeBar.getByRole("button", { name: new RegExp(c.ui.address) }).click();
  await page.getByRole("option", { name: /2001:db8/ }).click();
  await probeBar.locator('[data-family="ipv6"]').waitFor();
  await probeBar.getByText(c.probe.cacheUnchecked, { exact: true }).waitFor();
  if (viewport.width === 1024) {
    await probeBar.locator('[data-action="run-flow-verdict"]').click();
    await probeBar.locator('[data-slot="trace-comparison"]').waitFor();
    await probeBar.locator('[data-family="ipv6"]').waitFor();
    assert.equal(await probeBar.getByText(c.ui.addressChanged, { exact: true }).count(), 0);
  }
  await probeBar.getByRole("textbox", { name: c.probe.dstIpLabel }).fill("media.example.org");
  await probeBar.locator('[data-action="run-flow-verdict"]').click();
  await probeBar.locator('[data-family="ipv4"] [data-slot="priority-ruler"]').waitFor();
  await probeBar.getByText(c.ui.noMark, { exact: true }).waitFor();
  assert.equal(await probeBar.locator("[data-priority]").count(), 1);
  await probeBar.locator("summary").click();
  await probeBar.getByText(/media\.example\.org/).waitFor();
  if (viewport.width === 1024) await checkVerdictCancellation(probeBar, c);
  await closeFlowPanel(page, c);

  // Probe semantics and cascade deletion use the same endpoints at all widths.
  if (viewport.width !== 390 && viewport.width !== 1366) return;
  // An enabled empty rule has the lowest index but must never match the probe.
  const emptyRuleIgnored = await page.evaluate(async () => {
    const headers = { "Content-Type": "application/json" };
    const create = await fetch("/api/v1/flow/dst_ip_rules", {
      method: "POST", headers,
      body: JSON.stringify({
        flow_id: 102, index: 0, remark: "Empty source test", source: [], enable: true, override_dns: true,
        mark: { action: { t: "drop" }, flow_id: 0, allow_reuse_port: false },
      }),
    });
    if (!create.ok) return false;
    const trace = await fetch("/api/v1/services/routing/trace/verdict", {
      method: "POST", headers, body: JSON.stringify({ flow_id: 102, dst_ips: ["203.0.113.200"] }),
    });
    const { data } = await trace.json();
    return data.verdicts[0].effective_rule_source === "default";
  });
  assert.equal(emptyRuleIgnored, true);
  const rowsBefore = await page.evaluate(async () => {
    const paths = ["/api/v1/dns/rules", "/api/v1/flow/dst_ip_rules/flow/102"];
    const replies = await Promise.all(paths.map(async (url) => (await fetch(url)).json()));
    return replies.map(({ data }) => data.filter((rule) => rule.flow_id === 102).length);
  });
  assert.ok(rowsBefore.every((count) => count > 0));
  await flow(102).locator('[data-action="edit-flow"]').click();
  await flowPanelRoot(page).getByRole("button", { name: c.lanes.flowActions, exact: true }).click();
  await page.getByRole("menuitem", { name: c.lanes.deleteFlow, exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: c.lanes.deleteFlowTitle, exact: true });
  const description = c.lanes.deleteFlowDesc.replace("{{total}}", rowsBefore[0] + rowsBefore[1])
    .replace("{{dns}}", rowsBefore[0]).replace("{{destinations}}", rowsBefore[1]);
  await confirmation.getByText(description, { exact: true }).waitFor();
  await confirmation.getByRole("button", { name: c.ui.related, exact: true }).click();
  await flowPanelRoot(page).locator('[data-slot="flow-rulebook"] [data-target-flow-id="102"]').first().waitFor();
  await page.keyboard.press("Escape");
  await confirmation.getByRole("button", { name: c.lanes.deleteFlowConfirm, exact: true }).click();
  await flow(102).and(page.locator('[data-lane-state="referenced_only"]')).waitFor();
  const remaining = await page.evaluate(async () => {
    const paths = ["/api/v1/dns/rules", "/api/v1/flow/dst_ip_rules/flow/102"];
    return Promise.all(paths.map(async (url) => {
      const { data } = await (await fetch(url)).json();
      return data.filter((rule) => rule.flow_id === 102).length;
    }));
  });
  assert.deepEqual(remaining, [0, 0]);
  if (viewport.width === 1366) {
    await checkIncompleteFlowDirectory(page, baseUrl, c, copy);
  }
  if (viewport.width === 1920) {
    await page.goto(`${baseUrl}/#/network/flows?routerVersion=0.26.3`);
    await page.locator('[data-slot="compatibility-banner"]').waitFor();
    await flow(104).locator('[data-action="edit-flow"]').click();
    await flowPanelRoot(page).locator("form").waitFor();
    const dock = page.locator('[data-slot="router-terminal-dock"]');
    const terminal = page.locator('[data-action="toggle-terminal-header"]');
    await terminal.click();
    await dock.waitFor();
    await checkFlowPanelEdges(page);
    const bottom = async () => {
      const box = await flowPanelRoot(page).boundingBox();
      return box.y + box.height;
    };
    assert.equal((await dock.boundingBox()).y - await bottom(), 24);
    await terminal.click();
    await dock.waitFor({ state: "hidden" });
    assert.equal(viewport.height - await bottom(), 24);
  }
}

async function checkIncompleteFlowDirectory(page, baseUrl, copy, localeCopy) {
  await page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first()
    .getByRole("button", { name: localeCopy.preview.home, exact: true }).click();
  const channel = (id) => page.locator(`[data-slot="flow-ledger-row"][data-flow-id="${id}"]`);
  const inspector = flowPanelRoot(page);
  const reference = channel(112).and(page.locator('[data-lane-state="referenced_only"]'));
  await reference.waitFor();
  await channel(110).and(page.locator('[data-lane-state="rules_only"]')).waitFor();
  assert.equal(await channel(0).getByRole("switch").count(), 0);
  assert.equal(await channel(0).locator(rowMenuTrigger).count(), 0);
  await channel(0).locator('[data-action="inspect-dns"]').click();
  const source = inspector.locator('[data-slot="flow-dns-rule-row"]').filter({ has: page.locator('[data-target-flow-id="102"]') });
  const target = source.locator('[data-target-flow-id="102"]');
  await target.click();
  await inspector.locator('[data-family="ipv4"][data-route-state="observed"]').waitFor();
  await inspector.locator('[data-family="ipv6"][data-route-state="not_observed"]').waitFor();
  await inspector.locator('[data-action="flow-back"]:visible').click();
  await target.and(page.locator(":focus")).waitFor();
  await source.locator('[data-action="edit-flow-dns-rule"]').click();
  const editor = page.getByRole("dialog", { name: localeCopy.networkDns.ruleModal.editTitle, exact: true });
  await editor.waitFor();
  assertFlowPath(page);
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "hidden" });
  await closeFlowPanel(page, copy);
  await reference.locator('[data-action="adopt-flow"]').click();
  const adoption = page.getByRole("dialog", { name: copy.flowModal.createTitle, exact: true });
  await adoption.getByRole("button", { name: copy.flowModal.flowId }).getByText(/#112/).waitFor();
  await page.keyboard.press("Escape");
  await adoption.waitFor({ state: "hidden" });

  await page.goto(`${baseUrl}/#/network/flows`);
  const create = page.locator('[data-action="create-flow"]');
  await create.click();
  const modal = page.getByRole("dialog", { name: copy.flowModal.createTitle, exact: true });
  await modal.getByRole("button", { name: copy.flowModal.flowId }).click();
  const idSearch = modal.getByRole("combobox");
  await idSearch.fill("#110");
  assert.equal(await modal.getByRole("option").count(), 0);
  await idSearch.fill("#112");
  assert.equal(await modal.getByRole("option").count(), 0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
}


async function seedPolicyFlows(page, count) {
  return page.evaluate(async (targetCount) => {
    const get = async (url) => (await (await fetch(url)).json()).data;
    const post = async (url, data) => {
      const result = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!result.ok) throw new Error(`Failed to seed ${url}: ${result.status}`);
    };
    const [flows, dns, destinations] = await Promise.all([
      get("/api/v1/flow/rules"), get("/api/v1/dns/rules"), get("/api/v1/flow/dst_ip_rules"),
    ]);
    const used = new Set([0, ...flows.map((flow) => flow.flow_id)]);
    for (const rule of [...dns, ...destinations]) {
      used.add(rule.flow_id);
      if (rule.mark.action.t === "redirect") used.add(rule.mark.flow_id);
    }
    let last = 0;
    for (let id = 120; used.size < targetCount; id += 1) {
      if (used.has(id)) continue;
      await post("/api/v1/flow/rules", {
        flow_id: id, name: `Policy scale ${id}`, remark: "", enable: true,
        flow_match_rules: [], flow_targets: [],
      });
      used.add(id);
      last = id;
    }
    if (used.size !== targetCount) throw new Error(`Expected ${targetCount} flows, found ${used.size}`);
    if (!last) last = 217;
    await post("/api/v1/dns/rules", {
      ...dns[0], id: undefined, name: `Scale-only DNS rule ${last}`, flow_id: last, index: 40,
      source: [{ t: "config", match_type: "domain", value: "policy-scale.example.org" }],
    });
    await post("/api/v1/flow/dst_ip_rules", {
      flow_id: last, index: 20, remark: "Scale verdict rule", enable: true, override_dns: true,
      source: [{ t: "config", ip: "203.0.113.151", prefix: 32 }],
      mark: { action: { t: "redirect" }, flow_id: 104, allow_reuse_port: false },
    });
    return last;
  }, count);
}

async function checkPolicyBar(page, row, dns) {
  await row.waitFor();
  const box = await row.boundingBox();
  const bar = page.locator('[data-slot="workbench-bar"]');
  const bounds = await bar.evaluate((element, hasTabs) => {
    const tabs = element.querySelector('[data-slot="workbench-view-tabs"]');
    const range = document.createRange();
    const buttonClipping = [...tabs?.querySelectorAll("button") ?? []].map((button) => {
      range.selectNodeContents(button);
      const text = range.getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      const barRect = element.getBoundingClientRect();
      return Math.max(0, rect.left - text.left, text.right - rect.right, barRect.left - rect.left, rect.right - barRect.right);
    });
    const scroll = [...element.querySelectorAll("*")].filter((node) => {
      const style = getComputedStyle(node);
      return ["auto", "scroll"].includes(style.overflowX) && node.scrollWidth > node.clientWidth;
    }).length;
    return {
      height: element.getBoundingClientRect().height, bottom: element.getBoundingClientRect().bottom,
      overflow: element.scrollWidth - element.clientWidth, count: hasTabs ? tabs?.children.length : 0, scroll, buttonClipping,
    };
  }, dns);
  assert.equal(bounds.count, dns ? 3 : 0);
  assert.equal(bounds.scroll, 0);
  assert.ok(bounds.overflow <= 0, `Workbench overflow: ${JSON.stringify(bounds)}`);
  const ledgerOverflow = await row.evaluate((element) => {
    const ledger = element.closest('[data-slot="ledger-frame"]');
    return ledger ? ledger.scrollWidth - ledger.clientWidth : 0;
  });
  if (!dns) {
    const layout = await row.evaluate((element) => {
      const grid = element.closest('[data-slot="flows-workbench"]').querySelector('[data-slot="flow-card-grid"]');
      return { columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
        heights: new Set([...grid.children].map((child) => child.getBoundingClientRect().height)).size };
    });
    const width = page.viewportSize().width;
    assert.equal(layout.columns, width >= 1280 ? 3 : width >= 768 ? 2 : 1);
    if (width >= 768) assert.equal(layout.heights, 1);
  }
  assert.ok(ledgerOverflow <= 0, `Policy ledger includes ${ledgerOverflow}px of horizontal overflow`);
  assert.ok(bounds.buttonClipping.every((amount) => amount < 0.01), JSON.stringify(bounds));
  assert.ok(box.y >= bounds.bottom - 1, "The results sit below the toolbar");
  return { bar: bounds.height, rowY: box.y, clipping: Math.max(0, ...bounds.buttonClipping), scrollbars: bounds.scroll };
}

export async function checkPolicyWorkbenchScale(page, baseUrl, viewport, copy, { sizes = [16, 25], editors = false } = {}) {
  const dns = copy.networkDns;
  const flows = copy.networkFlows;
  const measurements = [];
  await page.goto(`${baseUrl}/#/network/flows`);
  const cards = page.locator('[data-slot="flow-ledger-row"]');
  await cards.first().waitFor();
  assert.ok(await cards.count() > 10);
  assert.equal(await cards.and(page.locator('[data-flow-id="218"], [data-flow-id="219"], [data-flow-id="220"]')).count(), 3);
  for (const count of sizes) {
    const last = await seedPolicyFlows(page, count);

    // Reload reads through each workbench toolbar while preserving the isolated demo store.
    await page.getByRole("button", { name: flows.refresh, exact: true }).click();
    const match = page.locator(`[data-slot="flow-ledger-row"][data-flow-id="${last}"]`);
    await match.waitFor();
    assert.equal(await cards.count(), count);
    const flowMeasure = await checkPolicyBar(page, cards.first(), false);
    assert.equal(await flowPanelRoot(page).count(), 0);

    await page.goto(`${baseUrl}/#/network/dns`);
    await page.getByRole("button", { name: dns.refresh, exact: true }).click();
    const rules = page.locator('[data-slot="dns-rule-step"]');
    const lastRule = page.locator(`[data-slot="dns-rule-step"][data-flow-id="${last}"]`);
    await lastRule.waitFor();
    const dnsMeasure = await checkPolicyBar(page, rules.first(), true);
    measurements.push({ count, dns: dnsMeasure, flows: flowMeasure });
    assert.equal(await page.locator('[data-slot="workspace-inspector"]').count(), 0);

    const dnsSearch = page.getByRole("searchbox", { name: dns.pipeline.search, exact: true });
    await dnsSearch.fill("policy-scale");
    await page.locator('[data-slot="dns-rule-step"][data-flow-id="0"]').first().waitFor({ state: "hidden" });
    assert.equal(await rules.count(), sizes.indexOf(count) + 1);
    await lastRule.locator('[data-slot="flow-chip"]').getByText(`#${last}`, { exact: true }).waitFor();
    await dnsSearch.clear();

    const scope = page.locator('[data-slot="scope-picker"] button[aria-haspopup="listbox"]');
    await scope.click();
    const menu = page.locator('[data-control-popover]:popover-open');
    await menu.getByRole("option").first().waitFor();
    assert.equal(await menu.getByRole("option").count(), count + 1);
    await menu.getByRole("combobox").fill(`#${last}`);
    await menu.getByRole("option").click();
    await page.waitForURL(new RegExp(`[?&]flow=${last}$`));
    await rules.filter({ has: page.locator('[data-slot="flow-chip"]') }).first().waitFor({ state: "hidden" });
    assert.equal(await rules.count(), 1);
    const openDnsProbe = page.getByRole("button", { name: dns.probe.label, exact: true });
    await openDnsProbe.click();
    const dnsProbe = page.locator('[data-slot="dns-probe-bar"]');
    await dnsProbe.getByText(dns.workbench.probeParameters, { exact: true }).waitFor();
    await dnsProbe.getByRole("button", { name: new RegExp(`#${last}`) }).waitFor();
    await openDnsProbe.click();

    const tabs = page.locator('[data-slot="workbench-view-tabs"]');
    await tabs.getByRole("button", { name: new RegExp(dns.tabs.redirects) }).click();
    assert.equal(await scope.count(), 0);
    await tabs.getByRole("button", { name: new RegExp(dns.tabs.upstreams) }).click();
    const upstreams = page.locator('[data-slot="dns-upstream-item"]');
    await upstreams.first().waitFor();
    await upstreams.first().locator('[data-action="filter-by-upstream"]').click();
    const inspector = viewport.width >= 1024
      ? page.locator('[data-slot="workspace-inspector"]') : page.getByRole("dialog");
    await inspector.locator('[data-slot="dns-reference-details"]').waitFor();
    await inspector.locator('[data-slot="dns-reference-details"] li button').first().click();
    const focusedRule = rules.and(page.locator(":focus"));
    await focusedRule.waitFor();
    const [nav, target] = await Promise.all([
      page.locator('[data-slot="section-subnav-sticky"]').boundingBox(), focusedRule.boundingBox(),
    ]);
    assert.ok(target.y >= nav.y + nav.height - 1, "Jumped DNS rule clears the sticky section navigation");
    await inspector.locator('[data-action="inspect-upstream-reference"]').click();
    await inspector.locator('[data-slot="dns-reference-details"] li button').first().waitFor();
    await inspector.getByRole("button", { name: dns.workbench.closeInspector, exact: true }).click();
    await tabs.getByRole("button", { name: new RegExp(dns.tabs.pipeline) }).click();

    await page.goto(`${baseUrl}/#/network/flows?exit=stream-exit`);
    await page.locator('[data-slot="active-filter-chip"]').filter({ hasText: "stream-exit" }).waitFor();
    await match.waitFor({ state: "hidden" });
    await page.locator('[data-slot="flow-ledger-row"][data-flow-id="102"]').waitFor();
    assert.equal(await cards.count(), 1);
    await page.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: flows.filters.clear, exact: true }).click();
    const flowSearch = page.getByRole("searchbox", { name: flows.filters.search, exact: true, includeHidden: true });
    await flowSearch.fill("policy-scale");
    await match.locator('[data-action="inspect-dns"]').click();
    const flowPanel = flowPanelRoot(page);
    await flowPanel.getByText(`Scale-only DNS rule ${last}`, { exact: true }).waitFor();
    assert.equal(await flowSearch.inputValue(), "policy-scale");
    assertFlowPath(page);
    if (editors && count === sizes.at(-1)) {
      await checkInPlaceFlowEdits(page, copy, match, last);
    }
    await closeFlowPanel(page, flows);
    await flowSearch.clear();
    if (count === sizes.at(-1)) {
      const dnsCount = match.locator('[data-action="inspect-dns"]');
      await dnsCount.scrollIntoViewIfNeeded();
      const scroll = await page.evaluate(() => window.scrollY);
      await dnsCount.click();
      await flowPanel.locator('[data-slot="flow-dns-rule-row"]').first().waitFor();
      await closeFlowPanel(page, flows);
      await dnsCount.and(page.locator(":focus")).waitFor();
      assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - scroll) <= 1);
    }
    await page.getByRole("button", { name: flows.workbench.verdictProbe, exact: true }).click();
    const probe = page.locator('[data-slot="flow-verdict-probe-bar"]');

    await probe.getByRole("button", { name: flows.probe.flowLabel }).click();
    await menu.getByRole("combobox").fill(`#${last}`);
    await menu.getByRole("option").click();
    await probe.getByRole("textbox", { name: flows.probe.dstIpLabel }).fill("203.0.113.151");
    await probe.locator('[data-action="run-flow-verdict"]').click();
    await probe.locator('[data-slot="flow-verdict-banner"]').waitFor();
    await page.locator('[data-action="inspect-verdict"]').click();
    const editor = flowPanelRoot(page);
    await editor.and(page.locator('[data-flow-view="destination"]')).waitFor();
    await page.locator('[data-slot="flow-ledger-row"][data-flow-id="104"][data-verdict-hit="true"]').waitFor();
    await editor.getByRole("textbox", { name: flows.dstModal.remark, exact: true }).fill("Scale verdict updated");
    const refreshed = ["/api/v1/flow/rules", "/api/v1/dns/rules"].map((path) => page.waitForResponse((response) =>
      new URL(response.url()).pathname === path && response.request().method() === "GET"));
    await editor.getByRole("button", { name: flows.dstModal.save, exact: true }).click();
    await probe.getByText(flows.ui.updated).waitFor();
    await Promise.all(refreshed);
    assert.equal(await probe.locator('[data-action="inspect-verdict"]').count(), 0);
    assert.equal(await page.locator('[data-verdict-hit="true"]').count(), 0);
    await probe.locator('[data-action="run-flow-verdict"]').click();
    await probe.locator('[data-slot="trace-comparison"]').waitFor();
    await probe.locator('[data-action="inspect-verdict"]').waitFor();
    await page.locator('[data-action="flush-route-cache"]').click();
    const reset = page.getByRole("dialog", { name: flows.actions.resetCacheTitle, exact: true });
    await reset.getByRole("button", { name: flows.actions.resetCacheConfirm, exact: true }).click();
    await probe.getByText(flows.ui.updated, { exact: true }).waitFor();
    assert.equal(await probe.locator('[data-action="inspect-verdict"]').count(), 0);
    assertFlowPath(page);
    await closeFlowPanel(page, flows);
    if (editors && count === sizes.at(-1)) await checkPolicyEditors(page, baseUrl, viewport, copy, last);
  }
  return measurements;
}

async function checkInPlaceFlowEdits(page, copy, channel, id) {
  const flows = copy.networkFlows;
  const dns = copy.networkDns;
  const panel = flowPanelRoot(page);
  await closeFlowPanel(page, flows);
  const search = page.getByRole("searchbox", { name: flows.filters.search, exact: true, includeHidden: true });
  await page.locator('[data-action="open-flow-filters"]').click();
  const filters = page.locator('[data-slot="workbench-popover"]:popover-open');
  await filters.getByRole("button", { name: new RegExp(flows.detail.ruleStatus) }).click();
  await filters.getByRole("option", { name: flows.detail.enabled, exact: true }).click();
  await page.keyboard.press("Escape");
  const activeStatus = page.locator('[data-slot="active-filter-chip"]').filter({ hasText: flows.detail.enabled });
  await activeStatus.waitFor();
  await channel.locator('[data-action="inspect-dns"]').click();
  const original = panel.locator('[data-slot="flow-dns-rule-row"]').filter({ hasText: `Scale-only DNS rule ${id}` });

  async function toggleWithUndo(row) {
    const control = row.getByRole("switch");
    const startChecked = await control.getAttribute("aria-checked");
    const switched = row.locator(`[role="switch"][aria-checked="${startChecked === "true" ? "false" : "true"}"]`);
    await control.click();
    await switched.waitFor();
    await page.locator('[data-slot="toast"]').getByRole("button", { name: copy.common.undo, exact: true }).click();
    await row.locator(`[role="switch"][aria-checked="${startChecked}"]`).waitFor();
    assertFlowPath(page);
  }

  async function deleteRule(row, title) {
    await row.getByRole("button", { name: flows.lanes.ruleActions, exact: true }).click();
    await page.getByRole("menuitem", { name: flows.lanes.deleteRule, exact: true }).click();
    const confirm = page.getByRole("dialog", { name: title, exact: true });
    await confirm.getByRole("button", { name: flows.lanes.deleteRuleConfirm, exact: true }).click();
    await row.waitFor({ state: "hidden" });
    assertFlowPath(page);
  }

  await original.locator('[data-action="edit-flow-dns-rule"]').click();
  const dnsEditor = page.getByRole("dialog", { name: dns.ruleModal.editTitle, exact: true });
  const nameField = (dialog) => dialog.getByRole("textbox", { name: dns.ruleModal.name, exact: true });
  await nameField(dnsEditor).fill(`Scale-only DNS rule ${id} updated`);
  await dnsEditor.getByRole("button", { name: dns.ruleModal.save, exact: true }).click();
  await dnsEditor.waitFor({ state: "hidden" });
  await original.getByText(`Scale-only DNS rule ${id} updated`, { exact: true }).waitFor();
  await toggleWithUndo(original);
  await panel.locator('[data-action="add-flow-dns-rule"]').click();
  const dnsCreate = page.getByRole("dialog", { name: dns.ruleModal.createTitle, exact: true });
  await dnsCreate.getByRole("button", { name: flows.dstModal.flowId }).getByText(`Policy scale ${id}`, { exact: true }).waitFor();
  await nameField(dnsCreate).fill("Temporary routing DNS");
  assert.ok(Number(await dnsCreate.getByRole("spinbutton", { name: dns.ruleModal.index, exact: true }).inputValue()) > 40);
  await dnsCreate.getByRole("button", { name: dns.ruleModal.create, exact: true }).click();
  await dnsCreate.waitFor({ state: "hidden" });
  await deleteRule(panel.locator('[data-slot="flow-dns-rule-row"]').filter({ hasText: "Temporary routing DNS" }), flows.inspector.deleteDnsTitle);

  await panel.locator('[data-slot="workbench-view-tabs"] button').nth(1).click();
  const redirect = panel.locator('[data-slot="dst-ip-rule-row"]').filter({ hasText: "Scale verdict rule" });
  const follow = redirect.locator('[data-target-flow-id="104"]');
  await follow.click();
  await panel.and(page.locator('[data-flow-view="exit"]')).waitFor();
  assert.equal(await search.inputValue(), "policy-scale");
  await page.locator('[data-action="flow-back"]:visible').click();
  await follow.and(page.locator(":focus")).waitFor();
  assertFlowPath(page);

  await panel.locator('[data-action="add-flow-ip-rule"]').click();
  const ipCreate = page.getByRole("dialog", { name: flows.dstModal.createTitle, exact: true });
  await ipCreate.getByRole("button", { name: flows.dstModal.flowId }).getByText(`Policy scale ${id}`, { exact: true }).waitFor();
  await ipCreate.getByRole("textbox", { name: flows.dstModal.remark, exact: true }).fill("Temporary routing IP");
  await ipCreate.getByRole("button", { name: flows.dstModal.addCidr, exact: true }).click();
  await ipCreate.getByRole("textbox", { name: flows.dstModal.cidrIpPlaceholder }).fill("203.0.113.101");
  await ipCreate.getByRole("spinbutton", { name: flows.dstModal.cidrPrefixPlaceholder }).fill("32");
  await ipCreate.getByRole("button", { name: flows.dstModal.create, exact: true }).click();
  await ipCreate.waitFor({ state: "hidden" });
  const ipRow = panel.locator('[data-slot="dst-ip-rule-row"]').filter({ hasText: "Temporary routing IP" });
  await ipRow.locator('[data-action="edit-flow-ip-rule"]').click();
  const ipEditor = page.getByRole("dialog", { name: flows.dstModal.editTitle, exact: true });
  await ipEditor.getByRole("textbox", { name: flows.dstModal.remark, exact: true }).fill("Temporary routing IP updated");
  await ipEditor.getByRole("button", { name: flows.dstModal.save, exact: true }).click();
  await ipEditor.waitFor({ state: "hidden" });
  await ipRow.getByText("Temporary routing IP updated", { exact: true }).waitFor();
  await toggleWithUndo(ipRow);
  await deleteRule(ipRow, flows.lanes.deleteRuleTitle);

  await closeFlowPanel(page, flows);
  await channel.locator('[data-action="edit-flow"]').click();
  const editor = flowPanelRoot(page);
  await editor.getByRole("heading", { name: new RegExp(`#${id}`) }).waitFor();
  await editor.getByRole("textbox", { name: flows.flowModal.remark, exact: true }).fill("Kept within the routing workspace");
  await editor.getByRole("button", { name: flows.flowModal.save, exact: true }).click();
  await editor.waitFor({ state: "hidden" });
  await activeStatus.waitFor();
  assert.equal(await search.inputValue(), "policy-scale");
  assertFlowPath(page);
  await page.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: flows.filters.clear, exact: true }).click();
  assert.equal(await search.inputValue(), "policy-scale");
  await channel.locator('[data-action="inspect-destination"]').click();
  await redirect.waitFor();
}

async function checkPolicyEditors(page, baseUrl, viewport, copy, last) {
  const dns = copy.networkDns;
  const flows = copy.networkFlows;
  const dialogs = page.getByRole("dialog");
  const menu = page.locator('[data-control-popover]:popover-open');
  const close = async (dialog, primary) => {
    await checkDialogLayout(dialog, viewport);
    const footer = dialog.locator('[data-slot="dialog-footer"]');
    const cancel = footer.getByRole("button", { name: copy.forms.cancel, exact: true });
    const submit = primary ? footer.getByRole("button", { name: primary, exact: true })
      : footer.getByRole("button").last();
    const [left, right] = await Promise.all([cancel.boundingBox(), submit.boundingBox()]);
    assert.ok(left.x < right.x, "Cancel belongs to the left of the primary action");
    await cancel.click();
    await dialog.waitFor({ state: "hidden" });
  };

  await page.goto(`${baseUrl}/#/network/dns`);
  await page.getByRole("button", { name: dns.workbench.create.pipeline, exact: true }).click();
  const rule = dialogs.filter({ has: page.getByRole("heading", { name: dns.ruleModal.createTitle, exact: true }) });
  const flowField = rule.getByRole("button", { name: dns.ruleModal.flowId });
  await flowField.click();
  await menu.getByRole("combobox").fill(`#${last}`);
  await menu.getByRole("option").click();
  assert.match(await flowField.getAttribute("aria-label"), new RegExp(`#${last}`));
  const ruleName = rule.getByRole("textbox", { name: dns.ruleModal.name, exact: true });
  await ruleName.fill("Preserved rule draft");
  const index = rule.getByRole("spinbutton", { name: dns.ruleModal.index, exact: true });
  await index.fill("-1");
  await rule.getByRole("button", { name: dns.ruleModal.create, exact: true }).click();
  await rule.getByText(dns.errors.invalidIndex, { exact: true }).waitFor();
  assert.equal(await ruleName.inputValue(), "Preserved rule draft");
  await close(rule, dns.ruleModal.create);

  const row = page.locator(`[data-slot="dns-rule-step"][data-flow-id="${last}"]`);
  await row.locator('[data-action="edit-dns-rule"]').click();
  const ruleEdit = page.getByRole("dialog", { name: dns.ruleModal.editTitle, exact: true });
  assert.equal(await ruleEdit.getByRole("button", { name: dns.ruleModal.flowId }).isDisabled(), true);
  await close(ruleEdit, dns.ruleModal.save);

  const tabs = page.locator('[data-slot="workbench-view-tabs"]');
  await tabs.getByRole("button", { name: new RegExp(dns.tabs.redirects) }).click();
  await page.getByRole("button", { name: dns.workbench.create.redirects, exact: true }).click();
  const redirect = page.getByRole("dialog", { name: dns.redirectModal.createTitle, exact: true });
  await redirect.getByRole("switch").first().waitFor();
  await close(redirect, dns.redirectModal.create);

  await tabs.getByRole("button", { name: new RegExp(dns.tabs.upstreams) }).click();
  await page.getByRole("button", { name: dns.workbench.create.upstreams, exact: true }).click();
  const upstream = page.getByRole("dialog", { name: dns.upstreamModal.createTitle, exact: true });
  await upstream.getByRole("button", { name: dns.upstreamModal.create, exact: true }).click();
  await upstream.getByText(dns.errors.invalidIps, { exact: true }).waitFor();
  await close(upstream, dns.upstreamModal.create);

  await page.getByRole("button", { name: dns.cache.title, exact: true }).click();
  await close(page.getByRole("dialog", { name: dns.cache.title, exact: true }));

  await page.goto(`${baseUrl}/#/network/flows`);
  await page.locator('[data-action="create-flow"]').click();
  const flow = page.getByRole("dialog", { name: flows.flowModal.createTitle, exact: true });
  await flow.getByRole("button", { name: flows.flowModal.flowId }).click();
  await menu.getByRole("combobox").fill("#117");
  await menu.getByRole("option").click();
  await flow.getByRole("button", { name: flows.flowModal.inboundAdd, exact: true }).click();
  await flow.getByRole("button", { name: flows.flowModal.targetsAdd, exact: true }).click();
  await close(flow, flows.flowModal.create);

  await page.locator(`[data-slot="flow-ledger-row"][data-flow-id="${last}"] [data-action="inspect-destination"]`).click();
  await flowPanelRoot(page).locator('[data-action="add-flow-ip-rule"]').click();
  const destination = page.getByRole("dialog", { name: flows.dstModal.createTitle, exact: true });
  await destination.getByRole("button", { name: flows.dstModal.flowId }).getByText(`Policy scale ${last}`, { exact: true }).waitFor();
  await destination.getByRole("button", { name: flows.dstModal.addGeo, exact: true }).click();
  await destination.getByRole("button", { name: flows.dstModal.geoNamePlaceholder }).waitFor();
  await destination.getByRole("button", { name: flows.dstModal.addPort, exact: true }).click();
  await close(destination, flows.dstModal.create);

  const flow104 = page.locator('[data-slot="flow-ledger-row"][data-flow-id="104"]');
  await closeFlowPanel(page, flows);
  await flow104.locator('[data-action="inspect-exit"]').click();
  await flowPanelRoot(page).getByRole("button", { name: flows.crossbar.shaperConfigure, exact: true }).first().click();
  const shaper = page.getByRole("dialog", { name: flows.shaperModal.title.split("{{name}}")[0] });
  await shaper.getByRole("switch").first().waitFor();
  await close(shaper);
}
