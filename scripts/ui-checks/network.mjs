/* global document, getComputedStyle */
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
  await checkLedgerRows(page.locator('[data-slot="dns-rule-step"]'));
  await page.locator('[data-action="open-dns-cache"]').click();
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

async function checkGeoFlow(page, baseUrl, viewport, copy) {
  await page.goto(`${baseUrl}/#/network/geo`);
  const rows = page.locator('[data-slot="geo-source-card"]');
  await checkLedgerRows(rows, { hasSwitch: false });

  const source = "custom-domains";
  const row = rows.and(page.locator(`[data-source-name="${source}"]`));
  assert.ok(await rows.count() > 1, "The Geo catalog needs multiple sources to exercise filtering");
  await page.locator("#geo-catalog-search").fill(source);
  await rows.and(page.locator(`:not([data-source-name="${source}"])`)).first().waitFor({ state: "hidden" });
  await row.waitFor();

  await row.locator(rowMenuTrigger).click();
  const menu = page.getByRole("menu", { name: copy.geo.catalog.columns.actions });
  await menu.getByRole("menuitem", { name: copy.geo.card.actions.deleteTooltip }).waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });

  await row.locator('[data-action="edit-source"]').click();
  const dialog = page.getByRole("dialog", { name: copy.geo.editor.editSiteTitle, exact: true });
  assert.equal(await dialog.locator("#geo-source-name").inputValue(), source);
  await dialog.locator(sharedSwitch).first().waitFor();
  await checkDialogLayout(dialog, viewport);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

async function checkSecurityFlow(page, baseUrl, viewport, copy) {
  await page.goto(`${baseUrl}/#/network/security`);
  await checkLedgerRows(page.locator('[data-slot="nat-v4-card"], [data-slot="nat-v6-card"], [data-slot="firewall-blacklist-card"]'));
  const row = page.locator('[data-slot="nat-v4-card"]').first();
  const name = await row.getByRole("heading").innerText();
  await row.getByRole("button", { name: `${copy.networkSecurity.common.edit} · ${name}`, exact: true }).click();

  const dialog = page.getByRole("dialog", { name: copy.networkSecurity.editor.editNat4Title, exact: true });
  const remark = dialog.getByRole("textbox", { name: copy.networkSecurity.editor.remarkLabel });
  assert.equal(await remark.inputValue(), name);
  await dialog.getByRole("button", { name: copy.networkSecurity.editor.save, exact: true }).waitFor();
  await checkDialogLayout(dialog, viewport);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

export async function checkNetworkFlows(page, baseUrl, viewport, copy) {
  await checkDnsFlow(page, baseUrl, viewport, copy);
  await checkGeoFlow(page, baseUrl, viewport, copy);
  await checkSecurityFlow(page, baseUrl, viewport, copy);
}

async function checkTopologyWorkbench(page, baseUrl, viewport, copy) {
  const c = copy.networkTopology;
  await page.goto(`${baseUrl}/#/network/topology`);
  const canvas = page.locator('[data-slot="logical-topology-canvas"]');
  if (viewport.width === 1024) {
    const tabs = page.getByRole("tablist", { name: c.modes.ariaLabel, exact: true });
    await tabs.waitFor();
    const bounds = await tabs.evaluate((element) => ({
      fits: element.scrollWidth <= element.clientWidth,
      belowKpis: element.getBoundingClientRect().top >=
        element.closest('[data-slot="topology-header"]').querySelector('[data-action="show-unmanaged"]').getBoundingClientRect().bottom,
    }));
    assert.deepEqual(bounds, { fits: true, belowKpis: true });
  }
  const wan = canvas.locator('[data-node-kind="wan-link"]').first();
  await wan.click();
  if (viewport.width >= 1024) {
    const inspector = page.locator('[data-slot="topology-docked-inspector"]');
    await inspector.waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    const [canvasBounds, inspectorBounds] = await Promise.all([canvas.boundingBox(), inspector.boundingBox()]);
    assert.ok(canvasBounds.x + canvasBounds.width <= inspectorBounds.x);
    assert.equal(inspectorBounds.width, 384);
    assert.equal(await inspector.evaluate((element) => getComputedStyle(element).backdropFilter), "none");
    assert.equal(await page.locator(".glass-veil:visible").count(), 0);
    const remove = inspector.getByRole("button", { name: c.inspector.deleteWan });
    await remove.hover();
    await canvas.locator('[data-slot="impact-overlay-banner"]').waitFor();
    await remove.click();
    await page.getByRole("dialog").waitFor();
    assert.ok(await page.locator(".glass-veil:visible").count() > 0);
    await page.keyboard.press("Escape");
    await inspector.getByRole("button", { name: c.actions.close, exact: true }).click();
  } else {
    const sheet = page.getByRole("dialog").and(page.locator('[data-slot="drawer"]'));
    await sheet.waitFor();
    const bounds = await sheet.boundingBox();
    assert.ok(Math.abs(bounds.y + bounds.height - viewport.height) < 2);
    await sheet.getByRole("button", { name: c.actions.close, exact: true }).click();
  }
  await page.locator('[data-action="show-unmanaged"]').click();
  await page.locator('[data-slot="unmanaged-tray"]:focus').waitFor();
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
  await page.getByRole("tab", { name: new RegExp(c.modes.ipv6Pd) }).click();
  const matrices = page.locator('[data-slot="pd-prefix-matrix"]');
  await matrices.first().waitFor();
  const counts = await matrices.evaluateAll((grids) => grids.map((grid) =>
    grid.querySelectorAll('[data-slot="pd-cell"]').length).sort((a, b) => a - b));
  assert.deepEqual(counts, [16, 256]);
  await page.locator('[data-slot="pd-observed-subnets"]').first().waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

async function checkFlowWorkbench(page, baseUrl, viewport, copy) {
  const c = copy.networkFlows;
  await page.goto(`${baseUrl}/#/network/flows`);
  const workbench = page.locator('[data-slot="flows-stage-header"]');
  await workbench.waitFor();
  const scales = await workbench.locator('[data-slot="metric-value"] strong').evaluateAll((values) => {
    const rootSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    return values.map((value) => Number.parseFloat(getComputedStyle(value).fontSize) / rootSize);
  });
  assert.deepEqual(scales, [1.5, 1.5, 1.5, 1.5]);
  const flow = (id) => page.locator(`[data-slot="policy-swimlane"][data-flow-id="${id}"]`);
  const search = page.getByRole("searchbox", { name: c.filters.search });
  await page.keyboard.press("/");
  await search.and(page.locator(":focus")).waitFor();
  await search.fill("Media Stream");
  await flow(104).waitFor({ state: "hidden" });
  await flow(102).waitFor();
  await search.clear();
  await flow(104).waitFor();
  const mobileFilters = viewport.width < 768;
  if (mobileFilters) await page.getByRole("button", { name: c.filters.title, exact: true }).click();
  const filterScope = mobileFilters ? page.getByRole("dialog", { name: c.filters.title }) : page;
  await filterScope.getByRole("button", { name: new RegExp(c.filters.action) }).click();
  await filterScope.getByRole("option", { name: c.lanes.markDrop, exact: true }).click();
  if (mobileFilters) await filterScope.getByRole("button", { name: c.filters.done, exact: true }).click();
  await flow(106).waitFor();
  await flow(102).waitFor({ state: "hidden" });
  if (mobileFilters) await page.getByRole("button", { name: new RegExp(c.filters.title) }).click();
  await filterScope.getByRole("button", { name: new RegExp(c.filters.action) }).click();
  await filterScope.getByRole("option", { name: c.filters.allActions, exact: true }).click();
  if (mobileFilters) await filterScope.getByRole("button", { name: c.filters.done, exact: true }).click();
  const rows = flow(102).locator('[data-slot="dst-ip-rule-row"]');
  await checkLedgerRows(rows);

  const collapse = flow(102).locator("h3 > button");
  await collapse.click();
  await rows.first().waitFor({ state: "hidden" });
  const collapsed = await flow(102).boundingBox();
  assert.ok(collapsed.height >= 48 && collapsed.height <= 56);
  await collapse.click();
  await rows.first().waitFor();

  await flow(102).getByRole("button", { name: c.lanes.addDstRule, exact: true }).click();
  const ruleDialog = page.getByRole("dialog");
  await ruleDialog.getByText(c.dstModal.sourcesEmpty, { exact: true }).waitFor();
  const usedPorts = c.dstModal.portCountMeta.replace("{{used}}", "1").replace("{{max}}", "32");
  await ruleDialog.locator('[data-slot="flow-port-count"]').getByText(usedPorts, { exact: true }).waitFor();
  await checkDialogLayout(ruleDialog, viewport);
  await page.keyboard.press("Escape");
  await ruleDialog.waitFor({ state: "hidden" });

  if (viewport.width === 1024) {
    await flow(102).getByRole("button", { name: c.lanes.flowActions, exact: true }).click();
    await page.getByRole("menuitem", { name: c.lanes.editFlow, exact: true }).click();
    const editor = page.getByRole("dialog", { name: c.flowModal.editTitle.replace("{{id}}", "102"), exact: true });
    const id = editor.getByRole("spinbutton", { name: c.flowModal.flowId, exact: true });
    assert.equal(await id.getAttribute("readonly"), "");
    assert.equal(await editor.getByRole("textbox", { name: c.flowModal.name, exact: true }).inputValue(), "Media Stream");
    await editor.getByPlaceholder(c.flowModal.qosPlaceholder, { exact: true }).first().waitFor();
    await checkDialogLayout(editor, viewport);
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "hidden" });
  }

  const probeBar = page.locator('[data-slot="flow-verdict-probe-bar"]');
  await probeBar.locator("summary").click();
  await probeBar.getByRole("textbox", { name: c.probe.dstIpLabel }).fill("203.0.113.27, 2001:db8::27");
  await probeBar.locator('[data-action="run-flow-verdict"]').click();
  await probeBar.locator('[data-family="ipv4"] [data-slot="verdict-undetermined-target"]').waitFor();
  await probeBar.locator('[data-family="ipv6"]').waitFor();
  assert.equal(await probeBar.getByText(c.probe.cacheUnchecked, { exact: true }).count(), 2);
  await probeBar.locator("summary").click();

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
  await flow(102).getByRole("button", { name: c.lanes.flowActions, exact: true }).click();
  await page.getByRole("menuitem", { name: c.lanes.deleteFlow, exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: c.lanes.deleteFlowTitle, exact: true });
  const description = c.lanes.deleteFlowDesc.replace("{{name}}", "Media Stream")
    .replace("{{dns}}", rowsBefore[0]).replace("{{destinations}}", rowsBefore[1]);
  await confirmation.getByText(description, { exact: true }).waitFor();
  await confirmation.getByRole("button", { name: c.lanes.deleteFlowConfirm, exact: true }).click();
  await flow(102).waitFor({ state: "hidden" });
  const remaining = await page.evaluate(async () => {
    const paths = ["/api/v1/dns/rules", "/api/v1/flow/dst_ip_rules/flow/102"];
    return Promise.all(paths.map(async (url) => {
      const { data } = await (await fetch(url)).json();
      return data.filter((rule) => rule.flow_id === 102).length;
    }));
  });
  assert.deepEqual(remaining, [0, 0]);
}

export async function checkWave3Network(page, baseUrl, viewport, copy) {
  await checkTopologyWorkbench(page, baseUrl, viewport, copy);
  await checkFlowWorkbench(page, baseUrl, viewport, copy);
}
