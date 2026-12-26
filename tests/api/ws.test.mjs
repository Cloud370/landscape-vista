import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLandscapeWsUrl, nextReconnectDelayMs, shouldReconnectClose } from "../../src/lib/domain/ws.ts";

const origin = "https://router.example:6443";
const auth = { origin, token: "header.payload.signature" };
const tasks = { kind: "docker-tasks" };
const pty = { kind: "pty" };

test("WebSocket URLs use the router origin, authenticated task routes and a single encoded interface segment", () => {
  assert.equal(buildLandscapeWsUrl(tasks, auth), "wss://router.example:6443/api/ws/docker/tasks?token=" + auth.token);
  const container = buildLandscapeWsUrl({ kind: "container-tasks" }, { ...auth, origin: "http://[::1]:8080" });
  assert.equal(container, "ws://[::1]:8080/api/ws/container/tasks?token=" + auth.token);
  const ifaceName = "br0.3/备份 ?#%&";
  const dump = new URL(buildLandscapeWsUrl({ kind: "iface-dump", ifaceName }, auth));
  assert.equal(dump.pathname, "/api/ws/dump/" + encodeURIComponent(ifaceName));
  assert.deepEqual([...dump.searchParams], [["token", auth.token]]);
  for (const name of ["", ".", ".."]) {
    assert.throws(() => buildLandscapeWsUrl({ kind: "iface-dump", ifaceName: name }, auth));
  }
  assert.throws(() => buildLandscapeWsUrl(tasks, { origin, token: null }));
  assert.throws(() => buildLandscapeWsUrl(tasks, { ...auth, origin: "ftp://router.example" }));
});

test("PTY sends the exact optional query fields, including zero-valued u16 dimensions", () => {
  const endpoint = { ...pty, shell: "/bin/sh &x=1", rows: 24, cols: 120, pixelWidth: 0, pixelHeight: 65535 };
  const url = new URL(buildLandscapeWsUrl(endpoint, auth));
  assert.equal(url.pathname, "/api/ws/pty/sessions");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    shell: endpoint.shell, rows: "24", cols: "120", pixel_width: "0", pixel_height: "65535", token: auth.token,
  });
  assert.deepEqual([...new URL(buildLandscapeWsUrl(pty, auth)).searchParams.keys()], ["token"]);
  for (const rows of [-1, 2.5, 65536]) {
    assert.throws(() => buildLandscapeWsUrl({ ...pty, rows }, auth), RangeError);
  }
});

test("reconnect starts at attempt zero, caps the delay and excludes intentional or terminal closes", () => {
  const options = { baseDelayMs: 200, maxDelayMs: 750 };
  assert.deepEqual([-1, 0, 1, 2, 10000].map((i) => nextReconnectDelayMs(i, options)), [200, 200, 400, 750, 750]);
  assert.equal(nextReconnectDelayMs(999), 30000);
  for (const code of [1001, 1006, 1011, 1012, 1013]) {
    assert.equal(shouldReconnectClose(code, false), true);
    assert.equal(shouldReconnectClose(code, true), false);
  }
  for (const code of [1000, 1002, 1008, 4001, 4401, 4403]) assert.equal(shouldReconnectClose(code, false), false);
});

globalThis.__VISTA_MOCK__ = false;
const { sessionManager, signOut } = await import("../../src/lib/api/session.ts");
const { createManagedWebSocket, openLandscapeWebSocket } = await import("../../src/lib/api/ws.ts");

function token(exp) {
  return "fixture." + Buffer.from(JSON.stringify({ sub: "tester", exp })).toString("base64url") + ".test";
}

function transport(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sockets = [];
  const listeners = new Set();
  const subscribe = sessionManager.subscribe;
  t.mock.method(sessionManager, "subscribe", (listener) => {
    listeners.add(listener);
    const remove = subscribe(listener);
    return () => { listeners.delete(listener); remove(); };
  });
  const nativeSocket = globalThis.WebSocket;
  globalThis.window = { location: { origin } };
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor(url) {
      super();
      this.url = new URL(url);
      sockets.push(this);
    }
    open() { this.readyState = 1; this.onopen?.(); }
    send(data) { this.sent.push(data); }
    close(code = 1000) {
      this.readyState = 3;
      this.onclose?.({ code });
      this.dispatchEvent(new Event("close"));
    }
  };
  t.after(() => {
    signOut();
    globalThis.WebSocket = nativeSocket;
    delete globalThis.window;
    assert.equal(listeners.size, 0);
  });
  return { sockets, listeners, tick: (ms) => t.mock.timers.tick(ms) };
}

test("anonymous callers cannot open sockets and sign-out closes both managed and raw connections", (t) => {
  const { sockets, listeners, tick } = transport(t);
  assert.throws(() => createManagedWebSocket(tasks));
  assert.throws(() => openLandscapeWebSocket(pty));
  assert.equal(sockets.length, 0);
  assert.equal(listeners.size, 0);
  sessionManager.setToken(token(1));
  const stream = createManagedWebSocket(tasks);
  const raw = openLandscapeWebSocket(pty);
  sockets[0].open();
  signOut();
  assert.equal(stream.getState(), "closed");
  assert.equal(sockets[0].readyState, 3);
  assert.equal(raw.readyState, 3);
  assert.equal(listeners.size, 0);
  tick(60000);
  assert.equal(sockets.length, 2);
});

test("task streams reconnect with the refreshed token, reset backoff on open and never queue sends", (t) => {
  const { sockets, listeners, tick } = transport(t);
  sessionManager.setToken(token(1));
  const received = [];
  const stream = createManagedWebSocket(tasks, { baseDelayMs: 100, onMessage: (e) => received.push(e.data) });
  assert.equal(stream.getState(), "connecting");
  assert.equal(stream.sendJson({ start: 1 }), false);
  assert.equal(sockets[0].url.searchParams.get("token"), token(1));
  sockets[0].close(1006);
  sessionManager.applyRefreshedToken(token(2), sessionManager.getGeneration());
  assert.equal(stream.getState(), "reconnecting");
  tick(99);
  assert.equal(sockets.length, 1);
  tick(1);
  assert.equal(sockets[1].url.searchParams.get("token"), token(2));
  sockets[1].close(1006);
  tick(199);
  assert.equal(sockets.length, 2);
  tick(1);
  sockets[2].open();
  assert.equal(stream.getState(), "open");
  const bytes = new Uint8Array([1, 2]);
  assert.equal(stream.sendRaw(bytes), true);
  assert.equal(stream.sendJson({ test: 1 }), true);
  assert.deepEqual(sockets[2].sent, [bytes, '{"test":1}']);
  const oldMessage = sockets[2].onmessage;
  oldMessage({ data: "event" });
  sockets[2].close(1012);
  tick(100);
  assert.equal(sockets.length, 4);
  oldMessage({ data: "late" });
  assert.deepEqual(received, ["event"]);
  sockets[3].close(1000);
  assert.equal(stream.getState(), "closed");
  assert.equal(listeners.size, 0);
  tick(60000);
  assert.equal(sockets.length, 4);
});

test("switching sessions closes live and connecting sockets and cancels pending retries", (t) => {
  const { sockets, listeners, tick } = transport(t);
  sessionManager.setToken(token(1));
  const streams = [tasks, { kind: "container-tasks" }, pty].map((endpoint) => createManagedWebSocket(endpoint));
  sockets[0].open();
  sockets[1].close(1006);
  assert.equal(streams[1].getState(), "reconnecting");
  const lateClose = sockets[0].onclose;
  sessionManager.setToken(token(2));
  lateClose({ code: 1006 });
  tick(60000);
  assert.equal(listeners.size, 0);
  assert.equal(sockets.length, 3);
  for (const socket of sockets) assert.equal(socket.readyState, 3);
  for (const stream of streams) {
    assert.equal(stream.getState(), "closed");
    assert.equal(stream.sendRaw("old session"), false);
  }
});

test("PTY reconnect requires opt-in, and explicit close cancels a pending reconnect permanently", (t) => {
  const { sockets, listeners, tick } = transport(t);
  sessionManager.setToken(token(1));
  const terminal = createManagedWebSocket(pty);
  sockets[0].close(1006);
  assert.equal(terminal.getState(), "closed");
  const optedIn = createManagedWebSocket(pty, { reconnect: true });
  sockets[1].close(1006);
  tick(500);
  assert.equal(sockets.length, 3);
  sockets[2].close(1006);
  optedIn.close();
  optedIn.close();
  tick(60000);
  assert.equal(sockets.length, 3);
  assert.equal(listeners.size, 0);
});
