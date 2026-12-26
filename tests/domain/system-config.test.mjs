import assert from "node:assert/strict";
import { test } from "node:test";
import { passwordIssues } from "../../src/lib/domain/system-config.ts";
import { queryClient } from "../../src/lib/query-client.ts";
import { queryKeys } from "../../src/lib/query-keys.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/system-config.ts"));
const prefix = "/api/v1/system/";
const sections = [
  ["time", "time", "time", "new_time"], ["ui", "ui", "ui", "new_ui"],
  ["lan_hostname", "lan_hostname", "lan_hostname", "new_lan_hostname"],
  ["dnsCache", "dns/cache", "cache", "new_cache"], ["doh", "dns/doh", "doh", "new_doh"],
  ["connectMetric", "metric/connect", "config", "config"], ["dnsMetric", "metric/dns", "config", "config"],
  ["selfMonitor", "self_monitor", "config", "config"], ["gateway", "gateway", "gateway", "new_gateway"],
];

test("all nine sections read and write their own hash and nested future fields without changing the snapshot", async (t) => {
  const controller = new AbortController();
  const requests = interceptRouter(t, apiHttp, ({ method, url }) => {
    const [, path, field] = sections.find(([, path]) => url === prefix + "config/edit/" + path);
    if (method === "get") return { hash: path, [field]: { future: { enabled: true, mode: 1 } } };
  });
  assert.equal(Object.keys(api.systemConfigSections).length, sections.length);
  for (const [name, path, field, write] of sections) {
    const section = api.systemConfigSections[name];
    const snapshot = await section.fetch(controller.signal);
    assert.equal(requests.at(-1).signal, controller.signal);
    assert.equal((await section.save(snapshot, { future: { enabled: false } })).kind, "success");
    assert.equal(snapshot[field].future.enabled, true);
    assert.equal(requests.at(-1).url, prefix + "config/edit/" + path);
    assert.equal(requests.at(-1).method, "post");
    assert.deepEqual(requests.at(-1).body, { expected_hash: path, [write]: { future: { enabled: false, mode: 1 } } });
  }
  assert.equal((await api.systemConfigSections.ui.save({ ui: {} }, {})).kind, "error");
  assert.equal(requests.length, 18);
});

test("stale edits are never retried and successful time sync refreshes settings", async (t) => {
  const key = queryKeys.config.all;
  queryClient.setQueryData(key, {});
  t.after(() => queryClient.clear());
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url.includes("/edit/")) throw { response: { status: 409, data: { error_id: "config.conflict" } } };
    if (url.endsWith("/sync_status")) return { last_offset_ms: -5, running: true };
  });
  assert.equal((await api.systemConfigSections.time.save({ hash: "h", time: {} }, {})).kind, "stale");
  assert.equal(queryClient.getQueryState(key).isInvalidated, false);
  assert.equal((await api.fetchTimeSyncStatus()).last_offset_ms, -5);
  assert.equal((await api.triggerTimeSync()).kind, "success");
  assert.equal(queryClient.getQueryState(key).isInvalidated, true);
  assert.deepEqual(requests.map(({ method, url }) => [method, url.slice(prefix.length)]), [
    ["post", "config/edit/time"], ["get", "time/sync_status"], ["post", "time/sync_now"],
  ]);
});

test("password validation follows UTF-8 byte length, keeps significant spaces and classifies external control", async (t) => {
  const request = { current_password: " old ", new_password: "甲乙Aa1", confirm_password: "甲乙Aa1" };
  assert.deepEqual(passwordIssues(request), []);
  const requests = interceptRouter(t, apiHttp, () => {
    throw { response: { status: 409, data: { error_id: "auth.password_managed_externally" } } };
  });
  for (const patch of [{ current_password: "" }, { confirm_password: "other" }, { new_password: "" },
    { new_password: "alllower1", confirm_password: "alllower1" }, { current_password: request.new_password }]) {
    const result = await api.updateRouterPassword({ ...request, ...patch });
    assert.equal(result.kind, "validation");
    assert.doesNotMatch(JSON.stringify(result), /甲乙| old /);
  }
  const result = await api.updateRouterPassword(request);
  assert.equal(result.kind, "conflict");
  assert.equal(result.reason, "managed-externally");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, prefix + "config/edit/auth");
  assert.deepEqual(requests[0].body, request);
});

test("TOML uses a JSON export and multipart validation before an explicit staged import", async (t) => {
  const file = new Blob(["[test]"]);
  const config = { version: "0.29.2", filename: "landscape_init.toml", content: "[test]" };
  const key = queryKeys.config.all;
  queryClient.setQueryData(key, {});
  t.after(() => queryClient.clear());
  const requests = interceptRouter(t, apiHttp, ({ url, params }) =>
    url === prefix + "config/export" ? config : { ...config, upload_only: params.upload_only });
  assert.deepEqual(await api.exportRouterConfig(), config);
  for (const uploadOnly of [true, undefined, false]) {
    const result = await api.importRouterConfig(file, { uploadOnly });
    assert.equal(result.kind, "success");
    assert.deepEqual(result.data, {
      stage: uploadOnly === false ? "staged" : "validated", version: config.version, filename: config.filename,
    });
    const { url, body, params } = requests.at(-1);
    assert.equal(url, prefix + "config/import");
    assert.equal(params.upload_only, uploadOnly !== false);
    assert.deepEqual([...body.keys()], ["file"]);
    assert.equal(await body.get("file").text(), config.content);
    assert.equal(queryClient.getQueryState(key).isInvalidated, uploadOnly === false);
  }
});

test("profile layout distinguishes absent and empty, using the original updated_at on PUT and DELETE", async (t) => {
  let layout = null;
  const requests = interceptRouter(t, apiHttp, () => ({ layout }));
  assert.equal(await api.fetchDashboardLayout("desktop"), null);
  await api.saveDashboardLayout("desktop", null, { widgets: [] });
  assert.equal(requests.at(-1).body.updated_at, 0);
  layout = { updated_at: 1712000123456, version: 1, widgets: [], future: true };
  assert.deepEqual(await api.fetchDashboardLayout("desktop"), layout);
  await api.saveDashboardLayout("desktop", layout, { updated_at: 1 });
  assert.deepEqual(requests.at(-1).body, layout);
  await api.resetDashboardLayout("desktop", layout);
  assert.deepEqual(requests.at(-1).params, { updated_at: layout.updated_at });
  assert.deepEqual(requests.map(({ method }) => method), ["get", "put", "get", "put", "delete"]);
  assert.ok(requests.every(({ url }) => url === prefix + "dashboard/desktop"));
});
