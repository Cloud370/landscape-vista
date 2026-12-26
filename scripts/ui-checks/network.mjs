/* global document */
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
