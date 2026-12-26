/* global document, getComputedStyle, IntersectionObserver */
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

async function openDnsCache(page, viewport, copy) {
  if (viewport.width >= 768) {
    await page.locator('[data-action="open-dns-cache"]').click();
  } else {
    await page.getByRole("button", { name: copy.workbench.more, exact: true }).click();
    await page.getByRole("menuitem", { name: copy.cache.title, exact: true }).click();
  }
}

async function checkDnsFlow(page, baseUrl, viewport, copy) {
  await page.goto(`${baseUrl}/#/network/dns`);
  await checkLedgerRows(page.locator('[data-slot="dns-rule-step"]'));
  await openDnsCache(page, viewport, copy.networkDns);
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
  await page.locator('[data-slot="flows-workbench"] [data-ledger-row]').first().waitFor();
  const flow = (id) => page.locator(`[data-slot="policy-swimlane"][data-flow-id="${id}"]`);
  const search = page.getByRole("searchbox", { name: c.filters.search });
  await page.keyboard.press("/");
  await search.and(page.locator(":focus")).waitFor();
  await search.fill("Media Stream");
  await flow(104).waitFor({ state: "hidden" });
  await flow(102).waitFor();
  await search.clear();
  await flow(104).waitFor();
  const filterScope = page.getByRole("dialog", { name: c.filters.title });
  await page.getByRole("button", { name: c.filters.title, exact: true }).click();
  await filterScope.getByRole("button", { name: new RegExp(c.filters.action) }).click();
  await filterScope.getByRole("option", { name: c.lanes.markDrop, exact: true }).click();
  await filterScope.getByRole("button", { name: c.filters.done, exact: true }).click();
  await flow(106).waitFor();
  await flow(102).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: c.filters.title, exact: true }).click();
  await filterScope.getByRole("button", { name: new RegExp(c.filters.action) }).click();
  await filterScope.getByRole("option", { name: c.filters.allActions, exact: true }).click();
  await filterScope.getByRole("button", { name: c.filters.done, exact: true }).click();
  const rows = flow(102).locator('[data-slot="dst-ip-rule-row"]');
  const collapse = flow(102).locator("h3 > button");
  await rows.first().waitFor({ state: "hidden" });
  const collapsed = await flow(102).boundingBox();
  assert.ok(collapsed.height >= 48 && collapsed.height <= 65, `Flow row height ${collapsed.height}`);
  await collapse.click();
  await checkLedgerRows(rows);
  await collapse.click();
  await rows.first().waitFor({ state: "hidden" });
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
  await page.getByRole("button", { name: c.workbench.verdictProbe, exact: true }).click();
  await probeBar.getByRole("textbox", { name: c.probe.dstIpLabel }).fill("203.0.113.27, 2001:db8::27");
  await probeBar.locator('[data-action="run-flow-verdict"]').click();
  await probeBar.locator('[data-family="ipv4"] [data-slot="verdict-undetermined-target"]').waitFor();
  await probeBar.locator('[data-family="ipv6"]').waitFor();
  assert.equal(await probeBar.getByText(c.probe.cacheUnchecked, { exact: true }).count(), 2);
  await page.getByRole("button", { name: c.workbench.verdictProbe, exact: true }).click();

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
  if (viewport.width === 1920) {
    const scale = await page.context().newPage();
    try {
      await checkPolicyWorkbenchScale(scale, baseUrl, viewport, copy, { editors: true });
    } finally {
      await scale.close();
    }
  }
  await checkFlowWorkbench(page, baseUrl, viewport, copy);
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
    const used = new Set([0, ...[...flows, ...dns, ...destinations].map((rule) => rule.flow_id)]);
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
    if (!last) throw new Error(`Expected fewer than ${targetCount} seeded flows`);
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

async function checkPolicyBar(page, row, viewport, dns) {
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
    const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {
      height: element.getBoundingClientRect().height, rootFontSize,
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
  assert.ok(ledgerOverflow <= 0, `Policy ledger includes ${ledgerOverflow}px of horizontal overflow`);
  assert.ok(bounds.buttonClipping.every((amount) => amount < 0.01), JSON.stringify(bounds));
  assert.equal(bounds.height, bounds.rootFontSize * 3);
  if (viewport.width >= 1024) {
    const expectedY = 169 * bounds.rootFontSize / 16;
    assert.ok(Math.abs(box.y - expectedY) <= 5, `First ${dns ? "DNS" : "Flow"} row Y: ${box.y}`);
  }
  return { bar: bounds.height, rowY: box.y, clipping: Math.max(0, ...bounds.buttonClipping), scrollbars: bounds.scroll };
}

export async function checkPolicyWorkbenchScale(page, baseUrl, viewport, copy, { sizes = [11, 25], editors = false } = {}) {
  const dns = copy.networkDns;
  const flows = copy.networkFlows;
  const measurements = [];
  await page.goto(`${baseUrl}/#/network/flows`);
  await page.locator('[data-slot="flows-workbench"] [data-ledger-row]').first().waitFor();
  for (const count of sizes) {
    const last = await seedPolicyFlows(page, count);

    // Reload reads through each workbench toolbar while preserving the isolated demo store.
    await page.getByRole("button", { name: flows.actions.more, exact: true }).click();
    await page.getByRole("menuitem", { name: flows.refresh, exact: true }).click();
    const cards = page.locator('[data-slot="policy-swimlane"]');
    const match = page.locator(`[data-slot="policy-swimlane"][data-flow-id="${last}"]`);
    await match.waitFor();
    assert.equal(await cards.count(), count);
    const flowMeasure = await checkPolicyBar(page, cards.first().locator("[data-ledger-row]"), viewport, false);
    assert.equal(await match.locator("h3 > button").getAttribute("aria-expanded"), "false");

    await page.goto(`${baseUrl}/#/network/dns`);
    await page.getByRole("button", { name: dns.workbench.more, exact: true }).click();
    await page.getByRole("menuitem", { name: dns.refresh, exact: true }).click();
    const rules = page.locator('[data-slot="dns-rule-step"]');
    const lastRule = page.locator(`[data-slot="dns-rule-step"][data-flow-id="${last}"]`);
    await lastRule.waitFor();
    const dnsMeasure = await checkPolicyBar(page, rules.first(), viewport, true);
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
    await menu.getByRole("combobox").fill(`Policy scale ${last}`);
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
    await inspector.locator('[data-action="inspect-upstream-reference"]').click();
    await inspector.locator('[data-slot="dns-reference-details"] li button').first().waitFor();
    await inspector.getByRole("button", { name: dns.workbench.closeInspector, exact: true }).click();
    await tabs.getByRole("button", { name: new RegExp(dns.tabs.pipeline) }).click();

    await page.goto(`${baseUrl}/#/network/flows?exit=stream-exit`);
    await page.getByText(flows.workbench.exitScope.replace("{{name}}", "stream-exit"), { exact: true }).waitFor();
    await match.waitFor({ state: "hidden" });
    await page.locator('[data-slot="policy-swimlane"][data-flow-id="102"]').waitFor();
    assert.equal(await cards.count(), 1);
    await page.getByRole("button", { name: flows.crossbar.clearFilter, exact: true }).click();
    await match.locator("header").getByRole("link").click();
    await page.waitForURL(new RegExp(`[?&]flow=${last}$`));
    await lastRule.waitFor();
    assert.equal(await rules.count(), 1);

    await page.goto(`${baseUrl}/#/network/flows`);
    await match.waitFor();
    await page.getByRole("button", { name: flows.workbench.verdictProbe, exact: true }).click();
    const probe = page.locator('[data-slot="flow-verdict-probe-bar"]');
    await probe.getByRole("radio", { name: flows.probe.modeFlow, exact: true }).click();
    await probe.getByRole("button", { name: flows.probe.flowLabel }).click();
    await menu.getByRole("combobox").fill(`Policy scale ${last}`);
    await menu.getByRole("option").click();
    await probe.getByRole("textbox", { name: flows.probe.dstIpLabel }).fill("203.0.113.151");
    await probe.locator('[data-action="run-flow-verdict"]').click();
    const matchedRule = match.locator('[data-slot="dst-ip-rule-row"][data-verdict-rule-hit="true"]');
    await matchedRule.waitFor();
    assert.equal(await match.locator("h3 > button").getAttribute("aria-expanded"), "true");
    const redirected = page.locator('[data-slot="policy-swimlane"][data-flow-id="104"]');
    assert.equal(await redirected.locator("h3 > button").getAttribute("aria-expanded"), "true");
    await matchedRule.evaluate((element) => new Promise((resolve, reject) => {
      const observer = new IntersectionObserver(([entry]) => {
        if (entry.intersectionRatio < 0.5) return;
        observer.disconnect();
        clearTimeout(timeout);
        resolve();
      }, { threshold: 0.5 });
      const timeout = setTimeout(() => {
        observer.disconnect();
        reject(new Error("Matched rule did not scroll into view"));
      }, 2500);
      observer.observe(element);
    }));
    await page.getByRole("button", { name: flows.workbench.verdictProbe, exact: true }).click();
    if (editors && count === sizes.at(-1)) await checkPolicyEditors(page, baseUrl, viewport, copy, last);
  }
  return measurements;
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

  await openDnsCache(page, viewport, dns);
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

  await page.getByRole("button", { name: flows.actions.more, exact: true }).click();
  await page.getByRole("menuitem", { name: flows.actions.newDstRule, exact: true }).click();
  const destination = page.getByRole("dialog", { name: flows.dstModal.createTitle, exact: true });
  await destination.getByRole("button", { name: flows.dstModal.flowId }).click();
  await menu.getByRole("combobox").fill(`#${last}`);
  await menu.getByRole("option").click();
  await destination.getByRole("button", { name: flows.dstModal.addGeo, exact: true }).click();
  await destination.getByRole("button", { name: flows.dstModal.geoNamePlaceholder }).waitFor();
  await destination.getByRole("button", { name: flows.dstModal.addPort, exact: true }).click();
  await close(destination, flows.dstModal.create);

  const flow104 = page.locator('[data-slot="policy-swimlane"][data-flow-id="104"]');
  await flow104.locator("h3 > button").click();
  await flow104.getByRole("button", { name: flows.crossbar.shaperConfigure, exact: true }).first().click();
  const shaper = page.getByRole("dialog", { name: flows.shaperModal.title.split("{{name}}")[0] });
  await shaper.getByRole("switch").first().waitFor();
  await close(shaper);
}
