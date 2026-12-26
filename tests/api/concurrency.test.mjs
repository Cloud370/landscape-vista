import assert from "node:assert/strict";
import { test } from "node:test";
import { executeOptimisticWrite } from "../../src/lib/api/concurrency.ts";
import {
  classifyWriteError, isDomainConflict, isStaleConfigConflict,
  mergePreservingUnknown, withExpectedHash, withUpdateAt,
} from "../../src/lib/domain/concurrency.ts";

test("only the two router version conflicts are stale, and only at HTTP 409", () => {
  for (const errorId of ["config.conflict", "lan_ipv6.config_conflict"]) {
    const error = { status: 409, errorId };
    assert.equal(isStaleConfigConflict(error), true);
    assert.equal(isDomainConflict(error), false);
    assert.equal(classifyWriteError(error), "stale");
    assert.equal(classifyWriteError({ ...error, status: 422 }), "validation");
    assert.equal(classifyWriteError({ ...error, status: 500 }), "error");
  }
  for (const errorId of [
    "enrolled_device.hostname_conflict", "wan_link.duplicate_ethernet_link",
    "dns_provider_profile.name_conflict", "iface.bridge_already_exists",
    "auth.password_managed_externally", "lan_ipv6.prefix_conflict.overlap", null,
  ]) {
    const error = { status: 409, errorId };
    assert.equal(isStaleConfigConflict(error), false);
    assert.equal(isDomainConflict(error), true);
    assert.equal(classifyWriteError(error), "conflict");
  }
  assert.equal(classifyWriteError({ status: 400, errorId: "dns_rule.cannot_change_flow" }), "validation");
  for (const error of [null, new Error(), { status: 401 }, { status: null }]) {
    assert.equal(classifyWriteError(error), "error");
  }
});

test("writes return the original result or error exactly once without replay", async () => {
  const saved = { update_at: 100.25 };
  const result = await executeOptimisticWrite(async () => saved);
  assert.equal(result.kind, "success");
  assert.equal(result.data, saved);
  for (const [kind, error] of [
    ["stale", { status: 409, errorId: "config.conflict" }],
    ["conflict", { status: 409, errorId: "dhcp.ip_conflict", args: { ip: "192.0.2.9" } }],
    ["validation", { status: 422, errorId: "iface.zone_mismatch" }],
    ["error", new Error("lost connection")],
  ]) {
    let attempts = 0;
    const failure = await executeOptimisticWrite(async () => { attempts++; throw error; });
    assert.equal(attempts, 1);
    assert.equal(failure.kind, kind);
    assert.equal(failure.error, error);
  }
});

test("editing JSON keeps unknown subtrees, skips undefined, replaces arrays and honors null", () => {
  const original = {
    enabled: true, future: [{ deeply: { retained: 1 } }],
    dns: { cache: { size: 20, next: "keep" }, options: [1, 2], note: "old" },
  };
  const patch = {
    enabled: false, absent: undefined,
    dns: { cache: { size: 0, next: undefined }, options: [{ edited: true }], note: null },
  };
  const snapshot = structuredClone(original);
  const result = mergePreservingUnknown(original, patch);
  assert.deepEqual(result, {
    enabled: false, future: original.future,
    dns: { cache: { size: 0, next: "keep" }, options: [{ edited: true }], note: null },
  });
  result.future[0].deeply.retained++;
  result.dns.options[0].edited = false;
  assert.deepEqual(original, snapshot);
  assert.equal(patch.dns.options[0].edited, true);
});

test("dangerous keys are stripped from the snapshot, edits and arrays at every level", () => {
  const unsafe = JSON.parse('{"__proto__":{"poison":1},"constructor":{"prototype":{"poison":2}},"prototype":3,"valid":4}');
  const original = { ...unsafe, preserved: unsafe, nested: { before: true } };
  const patch = { ...unsafe, nested: unsafe, replaced: [unsafe], safe: Object.assign(Object.create(null), { ok: 1 }) };
  const result = mergePreservingUnknown(original, patch);
  assert.deepEqual(result, {
    valid: 4, preserved: { valid: 4 }, nested: { before: true, valid: 4 },
    replaced: [{ valid: 4 }], safe: { ok: 1 },
  });
  assert.equal(Object.prototype.poison, undefined);
  assert.equal(Object.hasOwn(unsafe, "__proto__"), true);
});

test("file writes translate GET section names, preserving the hash and future fields", () => {
  for (const key of ["ui", "time", "lan_hostname", "cache", "doh", "gateway", "config"]) {
    const original = { hash: "opaque", [key]: { options: { known: 1, future: 2 } }, extra: [3] };
    const request = withExpectedHash(original, key, { options: { known: 4 } });
    assert.deepEqual(request, {
      expected_hash: "opaque", [key === "config" ? key : "new_" + key]: { options: { known: 4, future: 2 } },
      extra: [3],
    });
    assert.equal(original[key].options.known, 1);
  }
  assert.throws(() => withExpectedHash({ ui: {} }, "ui", {}), TypeError);
  assert.throws(() => withExpectedHash({ hash: "opaque" }, "ui", {}), TypeError);
});

test("existing entities echo the exact server timestamp even if an edit supplies a different one", () => {
  for (const update_at of [0, 1734578912.123456]) {
    const row = { update_at, id: "rule", mark: { flow_id: 1, future: true } };
    const written = withUpdateAt(row, { update_at: 99, mark: { flow_id: 2 } });
    assert.deepEqual(written, { update_at, id: "rule", mark: { flow_id: 2, future: true } });
    assert.equal(row.mark.flow_id, 1);
  }
  for (const update_at of [undefined, null, NaN, Infinity]) {
    assert.throws(() => withUpdateAt({ update_at }, { update_at: 9 }), TypeError);
  }
});
