import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { test } from "node:test";

test("binary downloads preserve bytes, bearer auth, cancellation, token refresh and 401 expiry", async (t) => {
  // Node skips type stripping in node_modules. Load just the SDK's TypeScript mutator.
  const sdk = import.meta.resolve("@landscape-router/types/mutator.ts");
  const loader = registerHooks({
    load(url, context, next) {
      if (url !== sdk) return next(url, context);
      const source = stripTypeScriptTypes(readFileSync(new URL(url), "utf8"));
      return { format: "module", source, shortCircuit: true };
    },
  });
  globalThis.__VISTA_MOCK__ = false;
  const { apiHttp, fetchBinaryBlob, initApiClient } = await import("../src/lib/api/client.ts");
  loader.deregister();
  const { sessionManager, signOut } = await import("../src/lib/api/session.ts");
  const adapter = apiHttp.defaults.adapter;
  t.after(() => { apiHttp.defaults.adapter = adapter; signOut(); });

  const token = (exp) => "test." + Buffer.from(JSON.stringify({ sub: "reader", exp })).toString("base64url") + ".test";
  const url = "/api/v1/geo/sites/source/dat";
  const { signal } = new AbortController();
  const bytes = new Blob([new Uint8Array([0, 255, 17])]);
  initApiClient();
  sessionManager.setToken(token(1));
  apiHttp.defaults.adapter = async (config) => {
    assert.equal(config.url, url);
    assert.equal(config.signal, signal);
    assert.equal(config.responseType, "blob");
    assert.equal(config.headers.Authorization, "Bearer " + token(1));
    return { config, data: bytes, status: 200, headers: { "x-refresh-token": token(2) } };
  };
  assert.equal(await fetchBinaryBlob(url, signal), bytes);
  assert.equal(sessionManager.getToken(), token(2));
  await assert.rejects(fetchBinaryBlob(url, AbortSignal.abort()), { status: null });
  assert.equal(sessionManager.getToken(), token(2));

  // Binary 404/409 JSON error blobs must preserve errorId, message and args.
  apiHttp.defaults.adapter = async (config) => {
    const body = JSON.stringify({ error_id: "geo.raw_dat_not_ready", message: "Refresh started", args: { name: "site" } });
    throw { config, message: "Request failed", response: { status: 404, data: new Blob([body], { type: "application/json" }) } };
  };
  await assert.rejects(fetchBinaryBlob(url), {
    status: 404, errorId: "geo.raw_dat_not_ready", message: "Refresh started", args: { name: "site" },
  });
  apiHttp.defaults.adapter = async (config) => {
    const body = JSON.stringify({ error_id: "geo.task_already_running", message: "Task running" });
    throw { config, message: "Request failed", response: { status: 409, data: new Blob([body], { type: "application/json" }) } };
  };
  await assert.rejects(fetchBinaryBlob(url), {
    status: 409, errorId: "geo.task_already_running", message: "Task running",
  });
  apiHttp.defaults.adapter = async (config) => {
    throw { config, message: "Gateway Error", response: { status: 502, data: new Blob(["not json"]) } };
  };
  await assert.rejects(fetchBinaryBlob(url), { status: 502, errorId: null, message: "Gateway Error" });

  apiHttp.defaults.adapter = async (config) => {
    throw { config, response: { status: 401, data: new Blob() } };
  };
  await assert.rejects(fetchBinaryBlob(url), { status: 401 });
  assert.equal(sessionManager.getToken(), null);
});
