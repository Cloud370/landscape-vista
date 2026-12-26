import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesGatewayScope, readGatewayScope } from "../../src/features/services/gateway/gateway-model.ts";
import { buildFlowDirectory } from "../../src/features/insights/connections/model.ts";
import { colorForFlowLane } from "../../src/features/network/flows/flows-workbench-model.ts";
import { flowColorForId } from "../../src/lib/domain/flow-colors.ts";
import { resolveTraceQuery } from "../../src/lib/domain/trace.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

test("flow colors follow IDs across views, reordered catalogs and missing entries", () => {
  const flows = [104, 7, 17, 0, 102].map((flowId) => ({ flowId, label: `#${flowId}`, exits: [] }));
  const connections = buildFlowDirectory(flows, undefined, "Default");
  const reversed = buildFlowDirectory([...flows].reverse().slice(1), undefined, "Default");
  for (const { flowId } of flows) {
    assert.equal(connections.get(flowId).color, flowColorForId(flowId));
    assert.equal(connections.get(flowId).color, colorForFlowLane(flowId));
    if (reversed.has(flowId)) assert.equal(reversed.get(flowId).color, connections.get(flowId).color);
  }
  assert.equal(flowColorForId(0), "var(--vista-flow-slate)");
  assert.equal(flowColorForId(1), flowColorForId(9));
  assert.notEqual(flowColorForId(7), flowColorForId(17));
});

test("a trace keeps the logged flow and type, including explicit Flow 0", () => {
  const device = { effective_flow_id_v4: 3, effective_flow_id_v6: 10 };
  for (const type of ["A", "AAAA", "HTTPS"]) {
    assert.deepEqual(resolveTraceQuery(type, 7, device), { recordType: type, flowId: 7 });
    assert.deepEqual(resolveTraceQuery(type, 0, device), { recordType: type, flowId: 0 });
  }
  assert.deepEqual(resolveTraceQuery("AAAA", undefined, device), { recordType: "AAAA", flowId: 10 });
  assert.deepEqual(resolveTraceQuery("A", undefined, device), { recordType: "A", flowId: 3 });
  for (const type of ["PTR", "TXT", "SRV"]) {
    assert.deepEqual(resolveTraceQuery(type, 7, device), { recordType: null, flowId: 7 });
  }
});

test("the DNS check sends the selected type and flow to the router", async (t) => {
  const { api, apiHttp } = await loadApi(() => import("../../src/lib/api/trace.ts"));
  const requests = interceptRouter(t, apiHttp, ({ url }) => url.endsWith("/check") ? {} : []);
  const { signal } = new AbortController();
  for (const type of ["A", "AAAA", "HTTPS"]) {
    const { recordType, flowId } = resolveTraceQuery(type, 17, { effective_flow_id_v4: 3, effective_flow_id_v6: 10 });
    await api.fetchDomainTrace("app.example", [], signal, flowId, recordType);
  }
  assert.deepEqual(requests.filter(({ url }) => url.endsWith("/check")).map(({ params }) => params),
    ["A", "AAAA", "HTTPS"].map((record_type) => ({ domain: "app.example", flow_id: 17, record_type, apply_filter: true })));
});

test("Gateway deep links match exact hostnames and rule IDs", () => {
  const rule = { id: "rule/api", domains: ["app.example", "*.apps.example"] };
  const matches = (query) => matchesGatewayScope(rule, readGatewayScope(new URLSearchParams(query)));
  assert.equal(matches("host=APP.Example."), true);
  assert.equal(matches("host=*.apps.example&rule=rule%2Fapi"), true);
  assert.equal(matches("rule=rule%2Fapi"), true);
  assert.equal(matches("host=unknown.example&rule=rule%2Fapi"), false);
  assert.equal(matches("host=other.app.example"), false);
  assert.equal(matches("rule=api"), false);
  assert.equal(matches("guide=gatewayReverseProxy"), true);
});
