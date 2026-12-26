import assert from "node:assert/strict";
import test from "node:test";
import {
  nextSidebarMode,
  parseSidebarPreference,
  resolveSidebarMode,
  sidebarModeForDrag,
  sidebarWidth,
} from "../../src/components/layout/sidebar-size.ts";

test("sidebar drag boundaries snap to the three widths and clamp expanded widths", () => {
  assert.equal(sidebarModeForDrag(35), "hidden");
  for (const width of [36, 56, 140]) assert.equal(sidebarModeForDrag(width), "rail");
  assert.equal(sidebarModeForDrag(141), "expanded");
  assert.equal(sidebarWidth("hidden", 236), 0);
  assert.equal(sidebarWidth("rail", 236), 56);
  assert.equal(sidebarWidth("expanded", 141), 216);
  assert.equal(sidebarWidth("expanded", 251.3), 251);
  assert.equal(sidebarWidth("expanded", 350), 280);
  assert.equal(nextSidebarMode[nextSidebarMode[nextSidebarMode.expanded]], "expanded");
});

test("sidebar preference validates stored modes and retains bounded expanded widths", () => {
  for (const raw of [null, "{bad", '{"mode":"mini"}']) assert.equal(parseSidebarPreference(raw), null);
  assert.deepEqual(parseSidebarPreference('{"mode":"rail","expandedWidth":252}'), { mode: "rail", expandedWidth: 252 });
  assert.deepEqual(parseSidebarPreference('{"mode":"hidden"}'), { mode: "hidden", expandedWidth: 236 });
  assert.deepEqual(parseSidebarPreference('{"mode":"expanded","expandedWidth":999}'), { mode: "expanded", expandedWidth: 280 });
});

test("a wide sidebar yields space at compact desktop widths until explicitly expanded there", () => {
  assert.equal(resolveSidebarMode(null, true), "expanded");
  assert.equal(resolveSidebarMode(null, false), "rail");
  const wide = parseSidebarPreference('{"mode":"expanded","expandedWidth":270}');
  assert.equal(resolveSidebarMode(wide, true), "expanded");
  assert.equal(resolveSidebarMode(wide, false), "rail");
  const compact = parseSidebarPreference('{"mode":"expanded","expandedOnCompact":true,"expandedWidth":270}');
  assert.equal(resolveSidebarMode(compact, false), "expanded");
  assert.equal(resolveSidebarMode(parseSidebarPreference('{"mode":"hidden"}'), true), "hidden");
});
