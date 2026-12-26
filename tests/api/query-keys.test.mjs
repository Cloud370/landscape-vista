import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { invalidationKeys, queryKeys } from "../../src/lib/query-keys.ts";

const modules = [
  "system", "overview", "trace", "devices", "topology", "flows", "dns", "geo",
  "security", "containers", "domains", "gateway", "insights", "config",
];

test("all module prefixes are distinct and system probes can refresh independently", async () => {
  const client = new QueryClient();
  for (const name of modules) client.setQueryData(queryKeys[name].all, name);
  for (const name of modules) assert.equal(client.getQueryData(queryKeys[name].all), name);

  const { info, capabilities } = queryKeys.system;
  client.setQueryData(info, "0.29.2");
  client.setQueryData(capabilities, []);
  await client.invalidateQueries({ queryKey: info });
  assert.equal(client.getQueryState(info).isInvalidated, true);
  assert.equal(client.getQueryState(capabilities).isInvalidated, false);
  assert.equal(client.getQueryState(queryKeys.system.all).isInvalidated, false);
  client.clear();
});

test("trace cache identity follows the submitted domain, flow and device match inputs", () => {
  const device = { entryId: "a", ip: "192.0.2.7", ipv6: "2001:db8::7", mac: "02:00:00:00:00:07" };
  const { domain, device: match } = queryKeys.trace;
  const client = new QueryClient();
  client.setQueryData(domain("a.example", 1, "A"), "answer");
  client.setQueryData(match(device), "match");
  assert.equal(client.getQueryData(match({ ...device, name: "Renamed" })), "match");
  for (const other of [
    domain("a.example", 1, "AAAA"), domain("a.example", 0, "A"), domain("b.example", 1, "A"),
    ...Object.keys(device).map((field) => match({ ...device, [field]: null })),
  ]) assert.equal(client.getQueryData(other), undefined);
  client.clear();
});

test("write groups invalidate dependent descendants and leave unrelated caches fresh", async () => {
  const cases = {
    topology: ["topology", "devices", "flows", "security"],
    deviceBinding: ["devices", "topology", "flows", "dns"],
    flows: ["flows", "devices", "dns", "insights"],
    dns: ["dns", "insights"],
    geo: ["geo", "flows", "dns", "security"],
    security: ["security", "flows"],
    containers: ["containers", "flows"],
    domains: ["domains", "dns", "gateway"],
    gateway: ["gateway", "domains"],
    config: ["config", "system", "dns", "domains", "gateway", "insights"],
  };
  for (const [write, dependencies] of Object.entries(cases)) {
    const client = new QueryClient();
    const keys = modules.map((name) => {
      const key = name === "system" ? queryKeys.system.capabilities
        : name === "trace" ? queryKeys.trace.domain("example.org", 7)
        : name === "overview" ? queryKeys.overview.all : [...queryKeys[name].all, "detail"];
      client.setQueryData(key, name);
      return [name, key];
    });
    const group = invalidationKeys[write];
    assert.equal(group.length, dependencies.length + 2);
    await Promise.all(group.map((queryKey) => client.invalidateQueries({ queryKey })));
    for (const [name, key] of keys) {
      const expected = ["overview", "trace", ...dependencies].includes(name);
      assert.equal(client.getQueryState(key).isInvalidated, expected, write + " -> " + name);
    }
    client.clear();
  }
});
