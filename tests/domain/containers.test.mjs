import assert from "node:assert/strict";
import { test } from "node:test";
import { logTailBytes, pageContainerLogs, prepareNativeContainer } from "../../src/lib/domain/containers.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/containers.ts"));
const { sessionManager, signOut } = await import("../../src/lib/api/session.ts");
const native = {
  id: "n", update_at: 1.25, network_mode: "bridge", network_id: "nw",
  config: { name: "vpn", image: "test:stable", env: { TOKEN: "private" }, future: true },
};
const network = { id: "nw", update_at: 3, name: "test", bridge_name: "br-ld1", gateway: "10.1.2.1", prefix: 24 };
const payload = {
  "docker/service": { t: "running" },
  "docker/containers": [
    { Id: "d", Names: ["/vpn"], Image: "test:stable", State: "running", Labels: { token: "private" }, Command: "private" },
    { Id: "q", Names: ["/quiet"], State: "exited" }, { Id: null, Names: null },
  ],
  "docker/images": [{ Id: "i", RepoTags: ["test:stable"], Size: 40, Containers: -1, Labels: { key: "private" } }],
  "docker/images/tasks": [{ id: "q", img_name: "test:v2", complete: false }],
  "docker/networks": [{ id: "nw", name: "default", iface_name: "docker0", containers: { d: { name: "vpn" } }, options: { k: "private" } }],
  "container/containers": [{ container: native, runtime: { status: "running", pid: 123 } }],
  "container/images": [{ id: "i", references: ["test:v2"] }],
  "container/images/tasks": [{ id: "t", image_name: "test:v2", complete: true, error: "private" }],
  "container/networks": [network],
  "services/routing/status": { ipv4_wan: [{ owner: { Link: "quiet" } }], ipv6_wan: [{ owner: { Netns: "vpn" } }] },
};

test("Bollard and native projections omit env, labels and errors, and only a registered Docker name owns the route", async (t) => {
  const signal = new AbortController().signal;
  const requests = interceptRouter(t, apiHttp, ({ url }) => payload[url.replace("/api/v1/", "")]);
  const bundle = await api.fetchContainersBundle(signal, { includeNative: true });
  assert.equal(requests.length, Object.keys(payload).length);
  assert.ok(requests.every((r) => r.signal === signal));
  assert.doesNotMatch(JSON.stringify(bundle), /private/);
  assert.equal(bundle.docker.state, "running");
  assert.deepEqual(bundle.docker.networks[0].members, ["vpn"]);
  assert.equal(bundle.docker.images[0].containers, null);
  assert.deepEqual(bundle.native.images[0].references, ["test:v2"]);
  assert.equal(bundle.native.tasks[0].failed, true);
  assert.equal(bundle.native.containers[0].pid, 123);
  assert.deepEqual(bundle.exits.map(({ runtime, name, running, registered }) => [runtime, name, running, registered]), [
    ["docker", "vpn", true, true], ["docker", "quiet", false, false], ["native", "vpn", true, false],
  ]);
  assert.deepEqual(bundle.exits[0].target, { t: "netns", container_name: "vpn" });
  assert.equal(bundle.exits[2].target, null);
});

test("disabled native support skips requests, missing routes degrade, and other native errors propagate", async (t) => {
  let status = 404;
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url.endsWith("/docker/service")) return { t: "stop" };
    throw { response: { status: url.includes("/container/") ? status : 503 } };
  });
  const basic = await api.fetchContainersBundle();
  assert.equal(basic.docker.state, "stopped");
  assert.equal(basic.docker.containers, null);
  assert.equal(basic.native, null);
  assert.ok(!requests.some(({ url }) => url.includes("/container/")));
  const fetch = () => api.fetchContainersBundle(undefined, { includeNative: true });
  for (status of [404, 501]) assert.equal((await fetch()).native, null);
  for (status of [401, 503]) await assert.rejects(fetch(), { status });
});

test("log pages count backwards inside a bounded byte tail while retaining blank lines and CRLF", async (t) => {
  assert.equal(logTailBytes(), 256 * 1024);
  assert.equal(logTailBytes(-1), 0);
  assert.deepEqual(pageContainerLogs("a\nb\n", { tailBytes: 0 }).lines, []);
  assert.deepEqual(pageContainerLogs("old\n末\n", { tailBytes: 4 }).lines, ["末"]);
  const logs = "a\r\n\r\nc\r\nd\r\n";
  assert.deepEqual(pageContainerLogs(logs, { pageSize: 2 }), { lines: ["c", "d"], atLimit: false, page: 1, pages: 2 });
  const requests = interceptRouter(t, apiHttp, () => ({ logs }));
  const page = await api.fetchNativeLogs("n", { tailBytes: 9e6, page: 3, pageSize: 2 });
  assert.deepEqual(page.lines, ["a", ""]);
  assert.equal(requests[0].params.tail_bytes, 2 * 1024 * 1024);
  assert.equal(requests[0].url, "/api/v1/container/containers/n/logs");
});

test("native edits preserve versioned specs and enforce network mode, stop and removal remain distinct", async (t) => {
  for (const patch of [{ network_id: null }, { network_mode: "none" }, { config: { name: "bad/name" } },
    { network_mode: "veth", network_id: null, ipv4: "10.0.0.2", host_ipv4: "10.0.0.2" }]) {
    assert.equal(prepareNativeContainer(native, patch).kind, "validation");
  }
  const requests = interceptRouter(t, apiHttp, ({ body }) => body);
  await api.fetchNativeContainer("n");
  await api.saveNativeContainer(null, native);
  assert.equal(requests.at(-1).body.id, undefined);
  const result = await api.saveNativeContainer(native, { config: { image: "test:v2" }, update_at: 8 });
  assert.deepEqual(result.data, { ...native, config: { ...native.config, image: "test:v2" } });
  await api.startNativeContainer("n");
  await api.restartNativeContainer("n");
  await api.stopNativeContainer("n");
  await api.deleteNativeContainer("n");
  assert.equal(requests.at(-1).params.force, false);
  await api.fetchNativeNetwork("nw");
  await api.saveNativeNetwork(null, network);
  await api.saveNativeNetwork(network, { prefix: 26 });
  await api.deleteNativeNetwork("nw");
  await api.pullNativeImage("test", "v2");
  assert.deepEqual(requests.at(-1).body, { image_name: "test", tag: "v2" });
  await api.removeNativeImage("i");
  assert.deepEqual(requests.map(({ method, url }) => method + " " + url.replace("/api/v1/container/", "")), [
    "get containers/n", "post containers", "put containers/n", "post containers/n/start", "post containers/n/restart",
    "post containers/n/stop", "delete containers/n", "get networks/nw", "post networks", "put networks/nw",
    "delete networks/nw", "post images/pull", "delete images/i",
  ]);
});

test("Docker actions retain PascalCase create bodies and full tagged references", async (t) => {
  const requests = interceptRouter(t, apiHttp);
  await api.startDockerService();
  await api.runDockerContainer("vpn", { Image: "test:v2" });
  assert.deepEqual(requests.at(-1).body, { Image: "test:v2" });
  await api.runDockerCommand({ image_name: "test" });
  await api.startDockerContainer("vpn");
  await api.stopDockerContainer("vpn");
  await api.removeDockerContainer("vpn");
  await api.pullDockerReference("registry.example/test:v2");
  assert.deepEqual(requests.at(-1).body, { image_name: "registry.example/test:v2", tag: null });
  await api.removeDockerImage("sha256:abc");
  await api.stopDockerService();
  assert.deepEqual(requests.map(({ method, url }) => method + " " + url.replace("/api/v1/docker/", "")), [
    "post service", "post containers/run/vpn", "post containers/run_cmd", "post containers/start/vpn",
    "post containers/stop/vpn", "post containers/remove/vpn", "post images/pull", "delete images/sha256%3Aabc", "delete service",
  ]);
});

test("task and PTY adapters all terminate on sign-out", (t) => {
  const sockets = [];
  const original = globalThis.WebSocket;
  globalThis.window = { location: { origin: "https://router.example" } };
  globalThis.WebSocket = class {
    constructor(url) { sockets.push(new URL(url)); }
    close() {}
  };
  t.after(() => { signOut(); globalThis.WebSocket = original; delete globalThis.window; });
  sessionManager.setToken("fixture." + Buffer.from('{"sub":"tester"}').toString("base64url") + ".test");
  const streams = [api.connectDockerTasks(), api.connectContainerTasks(), api.connectWebPty({ cols: 100 })];
  assert.deepEqual(sockets.map((url) => url.pathname), ["/api/ws/docker/tasks", "/api/ws/container/tasks", "/api/ws/pty/sessions"]);
  assert.equal(sockets[2].searchParams.get("cols"), "100");
  signOut();
  assert.ok(streams.every((stream) => stream.getState() === "closed"));
});
