import { delay, http, HttpResponse } from "msw";
import type {
  ApiFlowConfig,
  EgressTargetView,
  FlowMatchRequest,
  FlowMatchResult,
  FlowVerdictRequest,
  FlowVerdictResult,
  RouteStatusView,
  SingleVerdictResult,
  WanIpRuleConfig,
  WanLinkShaperConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import { ipMatchesPrefix } from "@/lib/domain/policy";
import { countFlowPorts, FLOW_PORT_LIMIT } from "@/lib/domain/flows";
import { deleteMockFlowDnsRules } from "./network-dns-fixtures";
import { getMockLanRoutes } from "./network-topology-fixtures";
import { getMockDockerExits } from "./services-containers-fixtures";
import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import {
  getMockScenario,
  subscribeMockScenario,
  type MockScenarioId,
} from "./scenarios";

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Deterministic mock-only GUID bridge matching useFlowsData and network-security-fixtures.
function toMockGuid(raw: string): string {
  if (GUID_RE.test(raw)) return raw;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i * 31), 0x01000193) >>> 0;
  }
  const h3 = Math.imul(h1 ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const h4 = Math.imul(h2 ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const hex = `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${h3.toString(16).padStart(8, "0")}${h4.toString(16).padStart(8, "0")}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const WAN_FIBER_ID = toMockGuid("wan-fiber-1");
const WAN_5G_ID = toMockGuid("wan-5g-2");

const DEV_HOME_TV = toMockGuid("dev-home-tv");
const DEV_HOME_LAPTOP = toMockGuid("dev-home-laptop");
const DEV_TV = toMockGuid("dev-tv");
const DEV_MACBOOK = toMockGuid("dev-macbook");
const DEV_WORKSTATION = toMockGuid("dev-workstation");
const DEV_CAM = toMockGuid("dev-cam");

// Mock device IP/MAC lookup so traceFlowMatch resolves device-based rules accurately.
const MOCK_DEVICE_ADDRESSES: Record<string, { mac: string; ipv4?: string; ipv6?: string }> = {
  [DEV_HOME_TV]: { mac: "02:bb:20:00:00:30", ipv4: "192.0.2.30" },
  [DEV_HOME_LAPTOP]: { mac: "02:bb:20:00:00:12", ipv4: "192.0.2.12" },
  [DEV_TV]: { mac: "02:cc:30:00:00:30", ipv4: "192.0.2.30", ipv6: "2001:db8:100::30" },
  [DEV_MACBOOK]: { mac: "02:cc:30:00:00:10", ipv4: "192.0.2.10", ipv6: "2001:db8:100::10" },
  [DEV_WORKSTATION]: { mac: "02:cc:30:00:00:15", ipv4: "192.0.2.15", ipv6: "2001:db8:100::15" },
  [DEV_CAM]: { mac: "02:cc:30:00:00:61", ipv4: "192.0.2.61" },
};

const BASE_TS = 1735004000.25;

interface ScenarioFlowsStore {
  flows: ApiFlowConfig[];
  destinations: WanIpRuleConfig[];
  shapers: WanLinkShaperConfig[];
  routing: Pick<RouteStatusView, "ipv4_wan" | "ipv6_wan">;
  cacheWarmed: boolean;
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const hex = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0");
  return `${prefix}0000-0000-4000-8000-0000${hex}`.slice(0, 36);
}

function nextUpdateAt(prev?: number): number {
  const candidate = Number((Date.now() / 1000).toFixed(3));
  return prev !== undefined && candidate <= prev ? Number((prev + 0.125).toFixed(3)) : candidate;
}

function buildFiberRouteEntry(defaultRoute = true, health: "healthy" | "unhealthy" | "unknown" = "healthy") {
  return {
    owner: { Link: WAN_FIBER_ID },
    health,
    info: {
      ifindex: 12,
      weight: 1,
      has_mac: false,
      is_docker: false,
      default_route: defaultRoute,
      iface_name: "ppp1",
      iface_ip: "203.0.113.8",
      gateway_ip: "203.0.113.1",
      mtu: 1492,
    },
  };
}

function build5gRouteEntry(health: "healthy" | "unhealthy" | "unknown" = "healthy") {
  return {
    owner: { Link: WAN_5G_ID },
    health,
    info: {
      ifindex: 14,
      weight: 1,
      is_docker: false,
      default_route: false,
      iface_name: "wwan0",
      iface_ip: "198.51.100.18",
      gateway_ip: "198.51.100.1",
      mtu: 1500,
    },
  };
}

function buildNetnsRouteEntry(name: string, ifaceName: string, ifindex: number, ip: string) {
  return {
    owner: { Netns: name },
    health: "healthy" as const,
    info: {
      ifindex,
      weight: 1,
      is_docker: true,
      default_route: false,
      iface_name: ifaceName,
      iface_ip: ip,
      gateway_ip: ip,
      mtu: 1500,
    },
  };
}

function createScenarioFlowsStore(scenario: MockScenarioId): ScenarioFlowsStore {
  if (scenario === "onboarding") {
    return {
      flows: [],
      destinations: [
        {
          id: "70000000-0000-4000-8000-000000000001",
          flow_id: 0,
          index: 10,
          enable: true,
          override_dns: false,
          qos: null,
          remark: "Domestic Direct",
          mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
          source: [{ t: "geo_key", name: "geoip.dat", key: "cn", attribute_key: null, inverse: false }],
          update_at: BASE_TS,
        },
      ],
      shapers: [],
      routing: {
        ipv4_wan: [buildFiberRouteEntry(true, "healthy")],
        ipv6_wan: [
          {
            owner: { Link: WAN_FIBER_ID },
            health: "healthy",
            info: {
              ifindex: 12,
              weight: 1,
              is_docker: false,
              default_route: true,
              iface_name: "ppp1",
              iface_ip: "2001:db8:100::8",
              gateway_ip: "fe80::1",
              mtu: 1492,
            },
          },
        ],
      },
      cacheWarmed: true,
    };
  }

  if (scenario === "home") {
    return {
      flows: [
        {
          id: "60000000-0000-4000-8000-000000000102",
          flow_id: 102,
          enable: true,
          name: "Media Stream",
          remark: "Media Stream",
          balance_mode: { t: "dst_ip" },
          flow_match_rules: [],
          flow_targets: [{ target: { t: "netns", container_name: "stream-exit" }, weight: 1 }],
          update_at: BASE_TS,
        },
        {
          id: "60000000-0000-4000-8000-000000000106",
          flow_id: 106,
          enable: true,
          name: "Kids Bedtime Block",
          remark: "Kids Bedtime Block",
          balance_mode: { t: "dst_ip" },
          flow_match_rules: [
            { mode: { t: "ip", ip: "192.0.2.128", prefix_len: 26 }, qos: null },
          ],
          flow_targets: [],
          update_at: BASE_TS + 1,
        },
      ],
      destinations: [
        {
          id: "70000000-0000-4000-8000-000000000013",
          flow_id: 102,
          index: 10,
          enable: true,
          override_dns: false,
          qos: "best_effort",
          remark: "Local ISP CDN Bypass",
          mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
          source: [{ t: "config", ip: "198.51.100.0", prefix: 24 }],
          update_at: BASE_TS + 2,
        },
        {
          id: "70000000-0000-4000-8000-000000000014",
          flow_id: 102,
          index: 20,
          enable: true,
          override_dns: false,
          qos: null,
          remark: "Archive mirror redirect",
          mark: { action: { t: "redirect" }, flow_id: 112, allow_reuse_port: false },
          source: [{ t: "config", ip: "203.0.113.0", prefix: 26 }],
          update_at: BASE_TS + 3,
        },
      ],
      shapers: [],
      routing: {
        ipv4_wan: [
          buildFiberRouteEntry(true, "healthy"),
          buildNetnsRouteEntry("stream-exit", "veth-stream", 41, "192.0.2.250"),
        ],
        ipv6_wan: [
          {
            owner: { Link: WAN_FIBER_ID },
            health: "healthy",
            info: {
              ifindex: 12,
              weight: 1,
              is_docker: false,
              default_route: true,
              iface_name: "ppp1",
              iface_ip: "2001:db8:100::8",
              gateway_ip: "fe80::1",
              mtu: 1492,
            },
          },
        ],
      },
      cacheWarmed: true,
    };
  }

  const isIncident = scenario === "incident";

  const baseDestinations: WanIpRuleConfig[] = [
    {
      id: "70000000-0000-4000-8000-000000000101",
      flow_id: 0,
      index: 10,
      enable: true,
      override_dns: false,
      qos: null,
      remark: "Domestic Direct CIDR",
      mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
      source: [
        { t: "geo_key", name: "geoip.dat", key: "cn", attribute_key: null, inverse: false },
        { t: "config", ip: "198.51.100.0", prefix: 25 },
      ],
      update_at: BASE_TS,
    },
    {
      id: "70000000-0000-4000-8000-000000000102",
      flow_id: 0,
      index: 20,
      enable: true,
      override_dns: true,
      qos: "video",
      remark: "Streaming Media Subnet",
      mark: { action: { t: "redirect" }, flow_id: 102, allow_reuse_port: false },
      source: [
        { t: "config", ip: "203.0.113.0", prefix: 26 },
        { t: "port", protocol: "tcp", start_port: 443, end_port: 443 },
      ],
      update_at: BASE_TS + 1,
    },
    {
      id: "70000000-0000-4000-8000-000000000103",
      flow_id: 102,
      index: 10,
      enable: true,
      override_dns: false,
      qos: "best_effort",
      remark: "Direct Domestic Mirrors",
      mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
      source: [{ t: "config", ip: "198.51.100.0", prefix: 24 }],
      update_at: BASE_TS + 2,
    },
    {
      id: "70000000-0000-4000-8000-000000000104",
      flow_id: 102,
      index: 20,
      enable: true,
      override_dns: false,
      qos: "voice",
      remark: "RTC Voice Escalate to Work",
      mark: { action: { t: "redirect" }, flow_id: 104, allow_reuse_port: false },
      source: [{ t: "port", protocol: "udp", start_port: 3478, end_port: 3479 }],
      update_at: BASE_TS + 3,
    },
    {
      id: "70000000-0000-4000-8000-000000000105",
      flow_id: 104,
      index: 10,
      enable: true,
      override_dns: true,
      qos: "voice",
      remark: "SSH & Git Priority",
      mark: { action: { t: "keep_going" }, flow_id: 104, allow_reuse_port: false },
      source: [
        { t: "config", ip: "203.0.113.64", prefix: 26 },
        { t: "port", protocol: "tcp", start_port: 22, end_port: 22 },
      ],
      update_at: BASE_TS + 4,
    },
    {
      id: "70000000-0000-4000-8000-000000000106",
      flow_id: 104,
      index: 30,
      enable: true,
      override_dns: false,
      qos: "bulk",
      remark: "Domestic Direct Bypass",
      mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
      source: [{ t: "geo_key", name: "geoip.dat", key: "cn", attribute_key: null, inverse: false }],
      update_at: BASE_TS + 5,
    },
    {
      id: "70000000-0000-4000-8000-000000000107",
      flow_id: 106,
      index: 10,
      enable: true,
      override_dns: false,
      qos: null,
      remark: "Drop Cloud Telemetry",
      mark: { action: { t: "drop" }, flow_id: 0, allow_reuse_port: false },
      source: [{ t: "config", ip: "198.51.100.128", prefix: 25 }],
      update_at: BASE_TS + 6,
    },
  ];

  if (scenario === "power") {
    baseDestinations.push({
      id: "70000000-0000-4000-8000-000000000220",
      flow_id: 220,
      index: 10,
      enable: true,
      override_dns: false,
      qos: null,
      remark: "Lab address exception awaiting channel setup",
      mark: { action: { t: "redirect" }, flow_id: 219, allow_reuse_port: false },
      source: [{ t: "config", ip: "2001:db8:241::48", prefix: 128 }],
      update_at: BASE_TS + 21,
    });
  }

  const studioFlows: ApiFlowConfig[] = scenario === "power"
    ? [
        "Studio previews", "Backup uplink", "Build artifacts", "Guest displays",
        "Device enrollment", "Lab updates", "Monitoring and home automation", "Conference room",
      ].map((name, index) => {
        const flowId = 210 + index;
        return {
          id: `60000000-0000-4000-8000-${String(flowId).padStart(12, "0")}`,
          flow_id: flowId,
          enable: true,
          name,
          remark: "",
          balance_mode: { t: "five_tuple" },
          flow_match_rules: index === 0 ? [] : [
            { mode: { t: "ip", ip: `198.51.100.${101 + index}`, prefix_len: 32 }, qos: null },
          ],
          flow_targets: [{ target: { t: "interface", link_id: index % 2 === 0 ? WAN_FIBER_ID : WAN_5G_ID }, weight: 1 }],
          update_at: BASE_TS + 20 + index,
        };
      })
    : [];

  return {
    flows: [
      {
        id: "60000000-0000-4000-8000-000000000102",
        flow_id: 102,
        enable: true,
        name: "Media Stream",
        remark: "Media Stream",
        balance_mode: { t: "five_tuple" },
        flow_match_rules: [
          { mode: { t: "device", device_id: DEV_TV }, qos: 3 },
          { mode: { t: "ip", ip: "2001:db8:100::30", prefix_len: 128 }, qos: null },
        ],
        flow_targets: [
          { target: { t: "netns", container_name: "stream-exit" }, weight: 3 },
          { target: { t: "interface", link_id: WAN_FIBER_ID }, weight: 1 },
        ],
        update_at: BASE_TS,
      },
      {
        id: "60000000-0000-4000-8000-000000000104",
        flow_id: 104,
        enable: true,
        name: "Work & Dev",
        remark: "Work & Dev",
        balance_mode: { t: "failover" },
        flow_match_rules: [
          { mode: { t: "device", device_id: DEV_WORKSTATION }, qos: 4 },
          { mode: { t: "device", device_id: DEV_MACBOOK }, qos: null },
          { mode: { t: "mac", mac_addr: "02:cc:30:00:00:20" }, qos: null },
        ],
        flow_targets: [
          { target: { t: "interface", link_id: WAN_FIBER_ID }, weight: 10 },
          { target: { t: "interface", link_id: WAN_5G_ID }, weight: 5 },
          { target: { t: "netns", container_name: "wg-office" }, weight: 1 },
        ],
        update_at: BASE_TS + 1,
      },
      {
        id: "60000000-0000-4000-8000-000000000106",
        flow_id: 106,
        enable: true,
        name: "IoT Isolated",
        remark: "IoT Isolated",
        balance_mode: { t: "dst_ip" },
        flow_match_rules: [
          { mode: { t: "device", device_id: DEV_CAM }, qos: null },
          { mode: { t: "ip", ip: "192.0.2.192", prefix_len: 26 }, qos: 1 },
        ],
        flow_targets: [],
        update_at: BASE_TS + 2,
      },
      {
        id: "60000000-0000-4000-8000-000000000108",
        flow_id: 108,
        enable: false,
        name: "Staging Sandbox",
        remark: "Staging Sandbox",
        balance_mode: { t: "five_tuple" },
        flow_match_rules: [
          { mode: { t: "ip", ip: "192.0.2.240", prefix_len: 28 }, qos: null },
        ],
        flow_targets: [
          { target: { t: "netns", container_name: "wg-office" }, weight: 2 },
          { target: { t: "interface", link_id: WAN_5G_ID }, weight: 1 },
        ],
        update_at: BASE_TS + 3,
      },
      ...studioFlows,
    ],
    destinations: baseDestinations,
    shapers: [
      {
        id: "80000000-0000-4000-8000-000000000010",
        link_id: WAN_FIBER_ID,
        enable: true,
        egress_kbps: 50_000,
        diffserv: "diffserv4",
        overhead: 18,
        mpu: 64,
        ack_filter: true,
        wash: false,
        update_at: BASE_TS,
      },
    ],
    routing: {
      ipv4_wan: [
        buildFiberRouteEntry(true, "healthy"),
        build5gRouteEntry(isIncident ? "unhealthy" : "healthy"),
        buildNetnsRouteEntry("stream-exit", "veth-stream", 41, "192.0.2.250"),
        buildNetnsRouteEntry("wg-office", "veth-wg0", 42, "192.0.2.251"),
      ],
      ipv6_wan: [
        {
          owner: { Link: WAN_FIBER_ID },
          health: "healthy",
          info: {
            ifindex: 12,
            weight: 1,
            is_docker: false,
            default_route: true,
            iface_name: "ppp1",
            iface_ip: "2001:db8:100::8",
            gateway_ip: "fe80::1",
            mtu: 1492,
          },
        },
        {
          owner: { Link: WAN_5G_ID },
          health: isIncident ? "unhealthy" : "healthy",
          info: {
            ifindex: 14,
            weight: 1,
            is_docker: false,
            default_route: false,
            iface_name: "wwan0",
            iface_ip: "2001:db8:200::18",
            gateway_ip: "fe80::2",
            mtu: 1500,
          },
        },
      ],
    },
    cacheWarmed: true,
  };
}

let activeScenario: MockScenarioId = getMockScenario();
let store: ScenarioFlowsStore = createScenarioFlowsStore(activeScenario);

subscribeMockScenario((next) => {
  activeScenario = next;
  store = createScenarioFlowsStore(next);
  void queryClient.invalidateQueries({ queryKey: queryKeys.flows.all });
});

function ensureStore(): ScenarioFlowsStore {
  const current = getMockScenario();
  if (current !== activeScenario) {
    activeScenario = current;
    store = createScenarioFlowsStore(current);
  }
  return store;
}

function evaluateMockFlowMatch(current: ScenarioFlowsStore, req: FlowMatchRequest): FlowMatchResult {
  const srcIpv4 = req.src_ipv4?.trim() || undefined;
  const srcIpv6 = req.src_ipv6?.trim() || undefined;
  const srcMac = req.src_mac?.trim().toLowerCase() || undefined;

  let flowByIpv4: number | null = null;
  let flowByIpv6: number | null = null;
  let flowByMac: number | null = null;

  const enabledFlows = [...current.flows]
    .filter((f) => f.enable)
    .sort((a, b) => a.flow_id - b.flow_id);

  for (const flow of enabledFlows) {
    for (const rule of flow.flow_match_rules) {
      const { mode } = rule;
      if (mode.t === "mac") {
        if (srcMac && mode.mac_addr.toLowerCase() === srcMac && flowByMac === null) {
          flowByMac = flow.flow_id;
        }
      } else if (mode.t === "ip") {
        if (srcIpv4 && !mode.ip.includes(":") && ipMatchesPrefix(srcIpv4, mode.ip, mode.prefix_len) && flowByIpv4 === null) {
          flowByIpv4 = flow.flow_id;
        }
        if (srcIpv6 && mode.ip.includes(":") && ipMatchesPrefix(srcIpv6, mode.ip, mode.prefix_len) && flowByIpv6 === null) {
          flowByIpv6 = flow.flow_id;
        }
      } else if (mode.t === "device") {
        const info = MOCK_DEVICE_ADDRESSES[mode.device_id];
        if (!info) continue;
        if (srcMac && info.mac.toLowerCase() === srcMac && flowByMac === null) {
          flowByMac = flow.flow_id;
        }
        if (srcIpv4 && info.ipv4 && info.ipv4 === srcIpv4 && flowByIpv4 === null) {
          flowByIpv4 = flow.flow_id;
        }
        if (srcIpv6 && info.ipv6 && info.ipv6.toLowerCase() === srcIpv6.toLowerCase() && flowByIpv6 === null) {
          flowByIpv6 = flow.flow_id;
        }
      }
    }
  }

  const effectiveV4 = flowByIpv4 ?? flowByMac ?? 0;
  const sourceV4 = flowByIpv4 !== null ? "ipv4" : flowByMac !== null ? "mac" : "default";
  const effectiveV6 = flowByIpv6 ?? flowByMac ?? 0;
  const sourceV6 = flowByIpv6 !== null ? "ipv6" : flowByMac !== null ? "mac" : "default";
  const effective = flowByIpv4 ?? flowByIpv6 ?? flowByMac ?? 0;
  const source =
    flowByIpv4 !== null ? "ipv4" : flowByIpv6 !== null ? "ipv6" : flowByMac !== null ? "mac" : "default";

  return {
    effective_flow_id: effective,
    effective_flow_id_v4: effectiveV4,
    effective_flow_id_v6: effectiveV6,
    effective_flow_source: source,
    effective_flow_source_v4: sourceV4,
    effective_flow_source_v6: sourceV6,
    flow_id_by_ip: flowByIpv4 ?? flowByIpv6,
    flow_id_by_ipv4: flowByIpv4,
    flow_id_by_ipv6: flowByIpv6,
    flow_id_by_mac: flowByMac,
  };
}

function dstRuleMatchesQuery(
  rule: WanIpRuleConfig,
  dstIp: string,
  dstPort?: number,
  l4Proto?: number,
): boolean {

  for (const src of rule.source) {
    if (src.t === "config") {
      if (ipMatchesPrefix(dstIp, src.ip, src.prefix)) return true;
    } else if (src.t === "geo_key") {
      const key = src.key.trim().toLowerCase();
      if (src.name === "geoip.dat" && key === "cn" && ipMatchesPrefix(dstIp, "198.51.100.0", 24)) return true;
    } else if (src.t === "port") {
      if (dstPort === undefined) continue;
      const protoOk =
        !src.protocol ||
        src.protocol === "any" ||
        (src.protocol === "tcp" && l4Proto === 6) ||
        (src.protocol === "udp" && l4Proto === 17);
      if (protoOk && dstPort >= src.start_port && dstPort <= src.end_port) return true;
    }
  }
  return false;
}

function getMockWanRoutes({ routing }: ScenarioFlowsStore) {
  return { ...routing, ipv4_wan: [...routing.ipv4_wan, ...getMockDockerExits()] };
}

function evaluateMockVerdict(current: ScenarioFlowsStore, req: FlowVerdictRequest): FlowVerdictResult {
  const flowRules = current.destinations
    .filter((rule) => rule.enable && rule.flow_id === req.flow_id)
    .sort((a, b) => a.index - b.index);

  const wanRoutes = getMockWanRoutes(current);
  const verdicts: SingleVerdictResult[] = req.dst_ips.map((dstIp) => {
    const ipv6 = dstIp.includes(":");
    const routes = ipv6 ? wanRoutes.ipv6_wan : wanRoutes.ipv4_wan;
    const routeByOwner = new Map(routes.map((entry) => [
      "Link" in entry.owner ? `interface:${entry.owner.Link}` : `netns:${entry.owner.Netns}`, entry,
    ]));
    const matchedRule = flowRules.find((rule) =>
      dstRuleMatchesQuery(rule, dstIp, req.dst_port, req.l4_proto),
    );
    const effectiveMark = matchedRule
      ? structuredClone(matchedRule.mark)
      : { action: { t: "keep_going" as const }, flow_id: req.flow_id, allow_reuse_port: false };
    const targetFlowId = effectiveMark.action.t === "redirect" ? effectiveMark.flow_id
      : effectiveMark.action.t === "direct" ? 0 : req.flow_id;
    const targetFlow = current.flows.find((flow) => flow.flow_id === targetFlowId && flow.enable);
    const balanceMode = targetFlow?.balance_mode ?? { t: "dst_ip" };
    let resolved = targetFlowId === 0
      ? routes.filter(({ info }) => info.default_route).map((route) => ({ route, weight: route.info.weight }))
      : (targetFlow?.flow_targets ?? []).flatMap(({ target, weight = 1 }) => {
          const route = routeByOwner.get(target.t === "interface"
            ? `interface:${target.link_id}` : `netns:${target.container_name}`);
          return route && weight > 0 ? [{ route, weight }] : [];
        });
    const healthy = resolved.filter(({ route }) => route.health !== "unhealthy");
    if (healthy.length) resolved = healthy;
    if (balanceMode.t === "failover") resolved = resolved.sort((a, b) => b.weight - a.weight).slice(0, 1);
    const total = resolved.reduce((sum, { weight }) => sum + weight, 0);
    const source = ipv6 ? req.src_ipv6 : req.src_ipv4;
    const key = balanceMode.t === "five_tuple"
      ? (source && req.l4_proto !== undefined ? `${source}/${dstIp}/${req.l4_proto}/${req.dst_port ?? 0}${req.src_port ? `/${req.src_port}` : ""}` : null)
      : dstIp;
    let bucket = key === null ? null
      : [...key].reduce((hash, ch) => (hash * 31 + ch.charCodeAt(0)) >>> 0, 0) % total;
    const candidates: EgressTargetView[] = effectiveMark.action.t === "drop" ? [] : resolved.map(({ route, weight }, idx) => {
      const selected = resolved.length === 1 || (bucket !== null && bucket >= 0 && bucket < weight);
      if (bucket !== null) bucket -= weight;
      return {
        iface_name: route.info.iface_name,
        ifindex: route.info.ifindex,
        is_docker: route.info.is_docker,
        link_chain_id: idx + 1,
        selected,
        weight_bps: Math.round(weight / total * 10_000),
      };
    });

    const selectedTarget = candidates.find((c) => c.selected) ?? null;
    const expectedMark = targetFlowId;

    return {
      dst_ip: dstIp,
      effective_mark: effectiveMark,
      effective_rule_source: matchedRule ? "ip_rule" : "default",
      ip_rule_match: matchedRule
        ? { priority: matchedRule.index, mark: structuredClone(matchedRule.mark) }
        : null,
      dns_rule_match: null,
      egress: effectiveMark.action.t === "drop" ? null : {
        balance_mode: balanceMode,
        candidates,
        selected_target: selectedTarget,
        target_flow_id: targetFlowId,
      },
      expected_cache_mark: expectedMark,
      has_cache: Boolean(source && current.cacheWarmed && selectedTarget),
      cached_mark: source && current.cacheWarmed && selectedTarget ? expectedMark : null,
      cache: {
        total_entries: source && current.cacheWarmed && selectedTarget ? 1 : 0,
        entries: source && current.cacheWarmed && selectedTarget
          ? [{ ...selectedTarget, layer: "l1", mark_value: expectedMark, consistent: true }]
          : [],
      },
      cache_consistent: true,
      lan_route: null,
    };
  });

  return { verdicts };
}

function mockPortLimitExceeded(rules: readonly WanIpRuleConfig[], candidate: WanIpRuleConfig) {
  return candidate.enable && candidate.source.some((source) => source.t === "port") &&
    countFlowPorts([...rules.filter((rule) => rule.flow_id === candidate.flow_id && rule.id !== candidate.id), candidate]) > FLOW_PORT_LIMIT;
}

function mockPortLimitError() {
  return HttpResponse.json({ error_id: "dst_ip_rule.flow_port_rule_limit_exceeded" }, { status: 422 });
}

export const networkFlowsMockHandlers = [
  // Flow rules CRUD
  http.get("/api/v1/flow/rules", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(ensureStore().flows) });
  }),

  http.get("/api/v1/flow/rules/flow_id/:id", async ({ params }) => {
    await delay(35);
    const flowId = Number(params.id);
    const hit = ensureStore().flows.find((f) => f.flow_id === flowId);
    if (!hit) return HttpResponse.json({ error_id: "flow.not_found" }, { status: 404 });
    return HttpResponse.json({ data: structuredClone(hit) });
  }),

  http.get("/api/v1/flow/rules/:id", async ({ params }) => {
    await delay(35);
    const id = String(params.id);
    const hit = ensureStore().flows.find((f) => f.id === id);
    if (!hit) return HttpResponse.json({ error_id: "flow.not_found" }, { status: 404 });
    return HttpResponse.json({ data: structuredClone(hit) });
  }),

  http.post("/api/v1/flow/rules", async ({ request }) => {
    await delay(75);
    const current = ensureStore();
    const payload = (await request.json()) as ApiFlowConfig;
    if (current.flows.some((f) => f.flow_id === payload.flow_id)) {
      return HttpResponse.json({ error_id: "flow.duplicate_flow_id" }, { status: 409 });
    }
    const created: ApiFlowConfig = {
      ...payload,
      id: makeId("6000"),
      name: payload.name ?? "",
      update_at: nextUpdateAt(),
    };
    current.flows.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.put("/api/v1/flow/rules/:id", async ({ params, request }) => {
    await delay(75);
    const current = ensureStore();
    const id = String(params.id);
    const idx = current.flows.findIndex((f) => f.id === id);
    if (idx === -1) return HttpResponse.json({ error_id: "flow.not_found" }, { status: 404 });
    const existing = current.flows[idx]!;
    const payload = (await request.json()) as ApiFlowConfig;
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    if (payload.flow_id !== existing.flow_id) {
      return HttpResponse.json({ error_id: "flow.cannot_change_id" }, { status: 400 });
    }
    const updated: ApiFlowConfig = {
      ...payload,
      id: existing.id,
      update_at: nextUpdateAt(existing.update_at),
    };
    current.flows[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/flow/rules/:id", async ({ params }) => {
    await delay(70);
    const current = ensureStore();
    const id = String(params.id);
    const flow = current.flows.find((f) => f.id === id);
    if (!flow) return HttpResponse.json({ error_id: "flow.not_found" }, { status: 404 });
    deleteMockFlowDnsRules(flow.flow_id);
    current.destinations = current.destinations.filter((rule) => rule.flow_id !== flow.flow_id);
    current.flows = current.flows.filter((f) => f.id !== id);
    return HttpResponse.json({ data: null });
  }),

  // Destination IP rules CRUD
  http.get("/api/v1/flow/dst_ip_rules", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(ensureStore().destinations) });
  }),

  http.get("/api/v1/flow/dst_ip_rules/flow/:flowId", async ({ params }) => {
    await delay(40);
    const flowId = Number(params.flowId);
    const list = ensureStore().destinations.filter((r) => r.flow_id === flowId);
    return HttpResponse.json({ data: structuredClone(list) });
  }),

  http.post("/api/v1/flow/dst_ip_rules", async ({ request }) => {
    await delay(75);
    const current = ensureStore();
    const payload = (await request.json()) as WanIpRuleConfig;
    const created: WanIpRuleConfig = {
      ...payload,
      id: makeId("7000"),
      update_at: nextUpdateAt(),
    };
    if (mockPortLimitExceeded(current.destinations, created)) return mockPortLimitError();
    current.destinations.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.post("/api/v1/flow/dst_ip_rules/batch", async ({ request }) => {
    await delay(80);
    const current = ensureStore();
    const rows = (await request.json()) as WanIpRuleConfig[];
    const updated = [...current.destinations];
    for (const row of rows) {
      const created = { ...row, id: makeId("7000"), update_at: nextUpdateAt() };
      if (mockPortLimitExceeded(updated, created)) return mockPortLimitError();
      updated.push(created);
    }
    current.destinations = updated;
    return HttpResponse.json({ data: null });
  }),

  http.put("/api/v1/flow/dst_ip_rules/:id", async ({ params, request }) => {
    await delay(75);
    const current = ensureStore();
    const id = String(params.id);
    const idx = current.destinations.findIndex((r) => r.id === id);
    if (idx === -1) return HttpResponse.json({ error_id: "dst_ip_rule.not_found" }, { status: 404 });
    const existing = current.destinations[idx]!;
    const payload = (await request.json()) as WanIpRuleConfig;
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    if (payload.flow_id !== existing.flow_id) {
      return HttpResponse.json({ error_id: "dst_ip_rule.cannot_change_flow" }, { status: 400 });
    }
    const updated: WanIpRuleConfig = {
      ...payload,
      id: existing.id,
      update_at: nextUpdateAt(existing.update_at),
    };
    if (mockPortLimitExceeded(current.destinations, updated)) return mockPortLimitError();
    current.destinations[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/flow/dst_ip_rules/:id", async ({ params }) => {
    await delay(70);
    const current = ensureStore();
    const id = String(params.id);
    current.destinations = current.destinations.filter((r) => r.id !== id);
    return HttpResponse.json({ data: null });
  }),

  // WAN Link CAKE Egress Shapers CRUD
  http.get("/api/v1/services/wan-link-shapers", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(ensureStore().shapers) });
  }),

  http.post("/api/v1/services/wan-link-shapers", async ({ request }) => {
    await delay(75);
    const current = ensureStore();
    const payload = (await request.json()) as WanLinkShaperConfig;
    if (current.shapers.some((s) => s.link_id === payload.link_id)) {
      return HttpResponse.json({ error_id: "wan_shaper.duplicate_link" }, { status: 409 });
    }
    const created: WanLinkShaperConfig = {
      ...payload,
      id: makeId("8000"),
      update_at: nextUpdateAt(),
    };
    current.shapers.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.put("/api/v1/services/wan-link-shapers/:id", async ({ params, request }) => {
    await delay(75);
    const current = ensureStore();
    const id = String(params.id);
    const idx = current.shapers.findIndex((s) => s.id === id);
    if (idx === -1) return HttpResponse.json({ error_id: "wan_shaper.not_found" }, { status: 404 });
    const existing = current.shapers[idx]!;
    const payload = (await request.json()) as WanLinkShaperConfig;
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: WanLinkShaperConfig = {
      ...payload,
      id: existing.id,
      update_at: nextUpdateAt(existing.update_at),
    };
    current.shapers[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/services/wan-link-shapers/:id", async ({ params }) => {
    await delay(70);
    const current = ensureStore();
    const id = String(params.id);
    current.shapers = current.shapers.filter((s) => s.id !== id);
    return HttpResponse.json({ data: null });
  }),

  // Routing status, end-to-end read-only trace probes, and explicit cache reset write
  http.get("/api/v1/services/routing/status", async () => {
    await delay(40);
    return HttpResponse.json({ data: structuredClone({ ...getMockWanRoutes(ensureStore()), ...getMockLanRoutes() }) });
  }),

  http.post("/api/v1/services/routing/trace/flow_match", async ({ request }) => {
    await delay(65);
    const body = (await request.json()) as FlowMatchRequest;
    return HttpResponse.json({ data: evaluateMockFlowMatch(ensureStore(), body) });
  }),

  http.post("/api/v1/services/routing/trace/verdict", async ({ request }) => {
    await delay(75);
    const body = (await request.json()) as FlowVerdictRequest;
    return HttpResponse.json({ data: evaluateMockVerdict(ensureStore(), body) });
  }),

  http.post("/api/v1/services/routing/reset_cache", async () => {
    await delay(90);
    ensureStore().cacheWarmed = false;
    return HttpResponse.json({ data: null });
  }),
];
