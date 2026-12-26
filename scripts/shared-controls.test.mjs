import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("shared controls expose accessible trigger and option markup; capped chips keep the selection", async () => {
  const server = await createServer({ mode: "test", server: { middlewareMode: true, ws: false } });
  try {
    const { renderFixtureControls } = await server.ssrLoadModule("/scripts/shared-controls-fixture.mjs");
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
  } finally {
    await server.close();
  }
});
