import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGeoOverview, prepareGeoIp, prepareGeoSite } from "../../src/lib/domain/geo.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const base = { id: "source", name: "Test #1", update_at: 8.125, enable: true };
const site = { ...base, source: { t: "url", url: "https://geo.example/site.dat", next_update_at: 0, geo_keys: [], extra: "keep" } };
const ip = { ...base, source: { t: "url", url: "https://geo.example/ip.txt", next_update_at: 0, format: "txt", txt_key: "NET" } };
const key = { name: site.name, key: "APP" };
const task = {
  source_id: site.id, kind: "site", phase: "downloading", bytes_done: 20, bytes_total: 100, started_at: 10, updated_at: 11,
};

test("Geo keys join by exact source name and tasks by kind, UUID and freshness", () => {
  const input = {
    sites: [site], ips: [ip], siteKeys: [key, key, { ...key, key: "VIDEO" }, { ...key, name: "other" }], ipKeys: null,
    siteTasks: [{ ...task, updated_at: 12, bytes_done: 45 }, task, { ...task, kind: "ip", updated_at: 14 }],
    ipTasks: [{ ...task, kind: "ip", phase: "parsing", bytes_total: 0 }],
  };
  const { sites, ips } = buildGeoOverview(input);
  assert.deepEqual(sites.sources[0].keys, ["APP", "VIDEO"]);
  assert.equal(sites.sources[0].progress, 0.45);
  assert.deepEqual([ips.sources[0].keys, ips.sources[0].progress, ips.sources[0].task.phase], [null, null, "parsing"]);
  const next = buildGeoOverview({ ...input, siteTasks: [], ipTasks: null });
  assert.equal(next.sites.sources[0].task, null);
  assert.equal(next.ips.tasks, null);
});

test("sources retain URL schedules and unrecognized fields and validate direct domain and CIDR entries", () => {
  const { data } = prepareGeoSite(site, { update_at: -1, source: { geo_keys: ["APP"] } });
  assert.deepEqual(data, { ...site, source: { ...site.source, geo_keys: ["APP"] } });
  const adguard = { t: "adguard_home", next_update_at: 0, url: "https://geo.example/adguard" };
  assert.equal(prepareGeoSite(null, { ...base, source: adguard }).kind, "create");
  for (const url of ["http://192.0.2.10:8080/site.dat", "http://[2001:db8::1]:8080/site.dat", "http://localhost/site.dat"]) {
    const localSite = { ...site, source: { ...site.source, url } };
    assert.equal(prepareGeoSite(null, localSite).kind, "create");
    assert.equal(prepareGeoSite(localSite, { enable: false }).kind, "update");
    const localIp = { ...ip, source: { ...ip.source, url } };
    assert.equal(prepareGeoIp(null, localIp).kind, "create");
    assert.equal(prepareGeoIp(localIp, { enable: false }).kind, "update");
  }
  assert.equal(prepareGeoSite(site, { source: { url: "file:///etc/example" } }).kind, "validation");
  assert.equal(prepareGeoIp(ip, { name: " " }).kind, "validation");
  const direct = (values) => ({ ...base, source: { t: "direct", data: [{ key: "APP", values }] } });
  assert.equal(prepareGeoIp(null, direct([{ ip: "2001:db8::", prefix: 129 }])).kind, "validation");
  assert.equal(prepareGeoIp(null, direct([{ ip: "192.0.2.0", prefix: 24 }])).kind, "create");
  assert.equal(prepareGeoSite(null, direct([{ match_type: "full", value: "", attributes: [] }])).kind, "validation");
});

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/geo.ts"));

test("optional caches and task failures preserve source catalogs while lookup and detail use typed query keys", async (t) => {
  const { signal } = new AbortController();
  const lookup = { match_type: "domain", value: "test.example", attributes: ["test"] };
  const responses = {
    sites: [site], ips: [ip], "sites/cache": [key], "sites/tasks": [task],
    "sites/cache/lookup": [{ key, values: [lookup] }], "ips/cache/lookup": [{ key, values: [{ ip: "2001:db8::", prefix: 48 }] }],
    "sites/cache/search": [key], "ips/cache/search": [key], "sites/cache/attributes": ["test"],
    "sites/cache/detail": { ...key, values: [lookup] }, "ips/cache/detail": { ...key, values: [] },
  };
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    const path = url.slice("/api/v1/geo/".length);
    if (path in responses) return responses[path];
    throw { response: { status: 503 } };
  });
  const result = await api.fetchGeoOverview(signal);
  assert.equal(result.sites.sources[0].task.phase, task.phase);
  assert.deepEqual([result.ips.sources[0].config, result.ips.keys, result.ips.tasks], [ip, null, null]);
  assert.deepEqual(await api.lookupGeoDomain("test.example", signal),
    [{ ...key, matches: [{ matchType: "domain", value: "test.example", attributes: ["test"] }] }]);
  assert.deepEqual(await api.lookupGeoIp("2001:db8::2", signal), [{ ...key, matches: ["2001:db8::/48"] }]);
  const query = { q: "AP", limit: 5 };
  await api.searchGeoSiteKeys(query, signal);
  await api.searchGeoIpKeys(query, signal);
  await api.fetchGeoSiteDetail(key, signal);
  await api.fetchGeoIpDetail(key, signal);
  assert.deepEqual(await api.fetchGeoSiteAttributes(key, signal), ["test"]);
  assert.deepEqual(requests.slice(6).map((r) => r.params), [
    { domain: "test.example" }, { ip: "2001:db8::2" }, query, query, key, key, key,
  ]);
  assert.ok(requests.every((r) => r.signal === signal));
  delete responses.sites;
  await assert.rejects(api.fetchGeoOverview(), { status: 503 });
});

test("Geo CRUD, refresh, cancel and multipart upload distinguish UUIDs from percent-encoded names", async (t) => {
  const requests = interceptRouter(t, apiHttp);
  const bytes = new Uint8Array([1, 0, 255, 4]);
  for (const [kind, config, save, batch, remove, refresh, one, cancel, upload] of [
    ["sites", site, api.saveGeoSite, api.importGeoSites, api.deleteGeoSite, api.refreshGeoSiteCache,
      api.refreshGeoSiteByName, api.cancelGeoSiteTask, api.uploadGeoSiteFile],
    ["ips", ip, api.saveGeoIp, api.importGeoIps, api.deleteGeoIp, api.refreshGeoIpCache,
      api.refreshGeoIpByName, api.cancelGeoIpTask, api.uploadGeoIpFile],
  ]) {
    await save(null, config);
    await save(config, { enable: false, update_at: 0 });
    await batch([config]);
    await refresh();
    await one(config.name);
    await cancel(config.id);
    await upload(config.name, new Blob([bytes]));
    await remove(config.id);
    const sent = requests.slice(-8);
    const root = "/api/v1/geo/" + kind;
    assert.deepEqual(sent.map((r) => [r.method, r.url.slice(root.length)]), [
      ["post", ""], ["put", "/source"], ["post", "/batch"], ["post", "/cache"],
      ["post", "/Test%20%231/refresh"], ["post", "/source/cancel"],
      ["post", "/Test%20%231/update_by_upload"], ["delete", "/source"],
    ]);
    assert.ok(sent.every((r) => r.url.startsWith(root)));
    assert.deepEqual(sent[1].body, { ...config, enable: false });
    assert.deepEqual(sent[2].body, [sent[0].body]);
    assert.deepEqual(new Uint8Array(await sent[6].body.get("file").arrayBuffer()), bytes);
  }
});

test("binary Geo files preserve bytes and distinguish a new background task, contention, cancellation and missing files", async (t) => {
  const { signal } = new AbortController();
  const bytes = new Blob([new Uint8Array([0, 255, 3])], { type: "application/octet-stream" });
  let failure;
  const requests = interceptRouter(t, apiHttp, () => {
    if (failure) throw { response: { status: failure.status, data: new Blob([JSON.stringify(failure)]) } };
    return bytes;
  });
  await assert.rejects(api.downloadGeoSiteFile("..", "dat"), TypeError);
  await assert.rejects(api.downloadGeoIpFile("source", "../tasks"), TypeError);
  await assert.rejects(api.downloadGeoIpFile("source", "dat", AbortSignal.abort()), { name: "AbortError" });
  assert.equal(requests.length, 0);
  for (const [kind, download] of [["sites", api.downloadGeoSiteFile], ["ips", api.downloadGeoIpFile]]) {
    failure = null;
    for (const file of ["dat", "snapshot"]) {
      const result = await download("source", file, signal);
      assert.equal(result.kind, "blob");
      assert.equal(result.blob, bytes);
      assert.equal(requests.at(-1).url, "/api/v1/geo/" + kind + "/source/" + file);
    }
    for (const [file, status, error_id, expected] of [
      ["snapshot", 404, "geo.raw_dat_not_ready", "refresh-started"],
      ["snapshot", 409, "geo.raw_dat_download_running", "task-running"],
      ["snapshot", 409, "geo.task_already_running", "task-running"],
      ["dat", 404, "geo.raw_dat_missing", "error"],
      ["snapshot", 404, "geo.raw_dat_missing", "error"],
      ["snapshot", 409, "geo.task_cancelled", "error"],
      ["snapshot", 500, "geo.raw_dat_read_failed", "error"],
    ]) {
      failure = { status, error_id, message: "test", args: { source: "one" } };
      const result = await download("source", file, signal);
      assert.equal(result.kind, expected);
      if (expected === "error") assert.deepEqual(result.error, { status, errorId: error_id, message: "test", args: failure.args });
    }
  }
  assert.ok(requests.every((r) => r.responseType === "blob" && r.signal === signal && r.method === "get"));
});
