import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("shared controls expose accessible trigger and option markup; capped chips keep the selection", async () => {
  const server = await createServer({ mode: "test", server: { middlewareMode: true, ws: false } });
  try {
    const { renderFixtureControls } = await server.ssrLoadModule("/tests/helpers/shared-controls-fixture.mjs");
    const { PageStateCard } = await server.ssrLoadModule("/src/components/ui/page-state.tsx");
    const html = renderToStaticMarkup(renderFixtureControls());
    assert.match(html, /data-slot="select-menu"/);
    const listbox = html.match(/role="combobox".*?aria-controls="([^"]+)"/)?.[1];
    assert.ok(listbox);
    assert.ok(html.includes(`id="${listbox}" role="listbox"`));
    assert.match(html, /<button[^>]+aria-haspopup="menu"[^>]+popoverTarget=/i);
    assert.match(html, /role="menuitem"[^>]+text-danger/);
    assert.match(html, /<li[^>]*>First<\/li><li[^>]*>Selected<\/li>/);
    assert.doesNotMatch(html, /<li[^>]*>(Second|Third)<\/li>/);
    assert.match(html, />\+2<\/button>/);
    const loadingHtml = renderToStaticMarkup(createElement(PageStateCard, { kind: "loading", description: "Loading" }));
    assert.match(loadingHtml, /role="status"[^>]*aria-busy="true"/);
  } finally {
    await server.close();
  }
});

test("selection popovers stay above the anchor as results shrink and close when clipped", async () => {
  const { positionControlPopover } = await import("../../src/components/ui/control-popover.ts");
  const view = {
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: { offsetLeft: 24, offsetTop: 90, width: 330, height: 420 },
    getComputedStyle: () => ({ overflowX: "visible", overflowY: "auto" }),
  };
  const trigger = {
    ownerDocument: { defaultView: view },
    getBoundingClientRect: () => ({ left: 25, right: 250, top: 420, bottom: 460, width: 225 }),
    parentElement: {
      parentElement: null,
      clientTop: 4,
      clientHeight: 396,
      getBoundingClientRect: () => ({ top: 100, bottom: 504 }),
    },
  };
  let contentHeight = 278;
  let closed = false;
  const popover = {
    style: {},
    dataset: {},
    scrollTop: 0,
    offsetWidth: 246,
    get offsetHeight() {
      return Math.min(contentHeight, this.style.maxHeight ? parseInt(this.style.maxHeight, 10) : Infinity);
    },
    hidePopover() { closed = true; },
  };
  assert.equal(positionControlPopover(popover, trigger, "start", true), true);
  assert.equal(popover.dataset.positioned, "");
  assert.equal(popover.dataset.side, "top");
  assert.equal(popover.style.left, "36px");
  assert.equal(popover.style.minWidth, "225px");
  assert.equal(popover.style.top, "136px");

  contentHeight = 30;
  assert.equal(positionControlPopover(popover, trigger, "start", true), true);
  assert.equal(popover.style.top, "384px");
  // The anchor still intersects the border, but ends up outside the scrollport.
  trigger.parentElement.clientHeight = 316;
  trigger.parentElement.getBoundingClientRect = () => ({ top: 100, bottom: 424 });
  assert.equal(positionControlPopover(popover, trigger), false);
  assert.equal(closed, true);
});
