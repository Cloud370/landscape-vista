import assert from "node:assert/strict";
import { test } from "node:test";
import { getResponse } from "msw";
import { createServer } from "vite";

test("the assembled mock registry has one handler per HTTP method and path", async (t) => {
  const vite = await createServer({ mode: "test", server: { middlewareMode: true, ws: false } });
  t.after(() => vite.close());
  const { handlers } = await vite.ssrLoadModule("/src/mocks/handlers.ts");
  const endpoints = handlers.flatMap(({ info }) =>
    info.method ? [`${info.method} ${info.path}`] : []);
  const duplicates = endpoints.filter((key, index) => endpoints.indexOf(key) !== index);
  assert.deepEqual(duplicates, []);

  const baseUrl = "http://localhost";
  const request = (path, method = "GET") =>
    getResponse(handlers, new Request(new URL(path, baseUrl), { method }), { baseUrl });
  const routingStatus = async () => {
    const response = await request("/api/v1/services/routing/status");
    assert.ok(response?.ok);
    return (await response.json()).data;
  };
  const dockerExits = ({ ipv4_wan }) => ipv4_wan.map(({ owner }) => owner.Netns)
    .filter((name) => name === "edge-proxy" || name === "relay-hk");

  const initial = await routingStatus();
  assert.ok(initial.ipv4_lan.length);
  assert.ok(initial.ipv6_wan.length);
  assert.ok(initial.ipv4_wan.some(({ owner }) => owner.Link));
  assert.deepEqual(dockerExits(initial), ["edge-proxy", "relay-hk"]);

  const stopped = await request("/api/v1/docker/containers/stop/relay-hk", "POST");
  assert.ok(stopped?.ok);
  const afterStop = await routingStatus();
  assert.deepEqual(dockerExits(afterStop), ["edge-proxy"]);
  assert.deepEqual(afterStop.ipv4_lan, initial.ipv4_lan);
  assert.deepEqual(afterStop.ipv6_wan, initial.ipv6_wan);
});
