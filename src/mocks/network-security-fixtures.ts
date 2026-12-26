import { delay, http, HttpResponse } from "msw";
import type {
  FirewallBlacklistConfig,
  PortConflictCheckResponse,
  StaticNatMappingV4ConfigView,
  StaticNatMappingV6ConfigView,
} from "@landscape-router/types/api/schemas/index.ts";
import { natV4PortRange } from "@/lib/domain/security";
import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import {
  getMockScenario,
  subscribeMockScenario,
  type MockScenarioId,
} from "./scenarios";

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Deterministic mock-only GUID bridge matching useSecurityData (kept identical without cross-importing src/mocks).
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

const DEV_ONB_MACBOOK = toMockGuid("dev-onb-macbook");
const DEV_HOME_NAS = toMockGuid("dev-home-nas");
const DEV_HOME_LAPTOP = toMockGuid("dev-home-laptop");
const DEV_NAS = toMockGuid("dev-nas");
const DEV_WORKSTATION = toMockGuid("dev-workstation");
const DEV_CONSOLE = toMockGuid("dev-console");
const DEV_MACBOOK = toMockGuid("dev-macbook");

interface ScenarioSecurityStore {
  blacklists: FirewallBlacklistConfig[];
  nat4: StaticNatMappingV4ConfigView[];
  nat6: StaticNatMappingV6ConfigView[];
}

function createScenarioStore(scenario: MockScenarioId): ScenarioSecurityStore {
  if (scenario === "onboarding") {
    return {
      blacklists: [
        {
          id: "bl-onb-default",
          enable: true,
          remark: "Known Scanner Subnets",
          source: [
            { t: "config", ip: "198.51.100.0", prefix: 24 },
            { t: "geo_key", name: "geoip", key: "scanner", inverse: false, attribute_key: null },
          ],
          update_at: 1735001001.1,
        },
      ],
      nat4: [],
      nat6: [],
    };
  }

  if (scenario === "home") {
    return {
      blacklists: [
        {
          id: "bl-home-scanners",
          enable: true,
          remark: "Scanner & Botnet Shield",
          source: [
            { t: "config", ip: "198.51.100.0", prefix: 24 },
            { t: "config", ip: "203.0.113.128", prefix: 25 },
            { t: "geo_key", name: "geoip", key: "botnet", inverse: false, attribute_key: null },
          ],
          update_at: 1735002001.25,
        },
      ],
      nat4: [
        {
          id: "nat4-home-nas",
          enable: true,
          remark: "Family NAS HTTPS & WebDAV",
          wan_link_id: WAN_FIBER_ID,
          l4_protocols: [6],
          lan_target: { t: "device", device_id: DEV_HOME_NAS },
          mapping_pair_ports: [
            { wan_port: 8443, lan_port: 443 },
            { wan_port: 5006, lan_port: 5006 },
          ],
          update_at: 1735002101.25,
        },
        {
          id: "nat4-home-wg",
          enable: true,
          remark: "Router WireGuard VPN",
          wan_link_id: null,
          l4_protocols: [17],
          lan_target: { t: "local" },
          mapping_pair_ports: [{ wan_port: 51820, lan_port: 51820 }],
          update_at: 1735002102.25,
        },
      ],
      nat6: [
        {
          id: "nat6-home-nas",
          enable: true,
          remark: "Family NAS IPv6 Direct HTTPS",
          wan_link_id: WAN_FIBER_ID,
          l4_protocols: [6],
          lan_target: { t: "device", device_ids: [DEV_HOME_NAS, DEV_HOME_LAPTOP] },
          port_config: { mode: "ports", ports: [443, 8443] },
          update_at: 1735002201.25,
        },
      ],
    };
  }

  const isIncident = scenario === "incident";

  return {
    blacklists: [
      {
        id: "bl-pwr-botnet",
        enable: true,
        remark: "Global Botnet & Abuse Shield",
        source: [
          { t: "config", ip: "198.51.100.0", prefix: 24 },
          { t: "config", ip: "203.0.113.64", prefix: 26 },
          { t: "config", ip: "2001:db8:bad::", prefix: 48 },
          { t: "geo_key", name: "geoip", key: "botnet", inverse: false, attribute_key: null },
          { t: "geo_key", name: "geoip", key: "tor-exit", inverse: false, attribute_key: null },
        ],
        update_at: 1735003001.5,
      },
      {
        id: "bl-pwr-staging",
        enable: isIncident,
        remark: "Emergency Incident Blocklist",
        source: [
          { t: "config", ip: "198.51.100.200", prefix: 32 },
          { t: "config", ip: "203.0.113.220", prefix: 30 },
          { t: "geo_key", name: "geoip", key: "high-risk", inverse: false, attribute_key: "scan" },
        ],
        update_at: 1735003002.5,
      },
    ],
    nat4: [
      {
        id: "nat4-pwr-nas-web",
        enable: true,
        remark: "Home NAS Reverse Proxy & Sync",
        wan_link_id: WAN_FIBER_ID,
        l4_protocols: [6],
        lan_target: { t: "device", device_id: DEV_NAS },
        mapping_pair_ports: [
          { wan_port: 80, lan_port: 80 },
          { wan_port: 443, lan_port: 443 },
          { wan_port: 8443, lan_port: 443 },
          ...natV4PortRange(18080, 18082, 8080),
        ],
        update_at: 1735003101.5,
      },
      {
        id: "nat4-pwr-game",
        enable: true,
        remark: "Console Multiplayer Lobby Range",
        wan_link_id: WAN_FIBER_ID,
        l4_protocols: [6, 17],
        lan_target: { t: "device", device_id: DEV_CONSOLE },
        mapping_pair_ports: [
          { wan_port: 3074, lan_port: 3074 },
          ...natV4PortRange(25565, 25575, 25565),
        ],
        update_at: 1735003102.5,
      },
      {
        id: "nat4-pwr-wg",
        enable: true,
        remark: "Router WireGuard Mesh",
        wan_link_id: null,
        l4_protocols: [17],
        lan_target: { t: "local" },
        mapping_pair_ports: [
          { wan_port: 51820, lan_port: 51820 },
          { wan_port: 51821, lan_port: 51821 },
        ],
        update_at: 1735003103.5,
      },
      {
        id: "nat4-pwr-lab-raw",
        enable: false,
        remark: "Lab Sandbox Preview (Paused)",
        wan_link_id: WAN_5G_ID,
        l4_protocols: [6],
        lan_target: { t: "address", ipv4: "192.0.2.88" },
        mapping_pair_ports: [{ wan_port: 9090, lan_port: 8080 }],
        update_at: 1735003104.5,
      },
    ],
    nat6: [
      {
        id: "nat6-pwr-nas-ports",
        enable: true,
        remark: "Home NAS IPv6 HTTPS & QUIC",
        wan_link_id: WAN_FIBER_ID,
        l4_protocols: [6, 17],
        lan_target: { t: "device", device_ids: [DEV_NAS, DEV_MACBOOK] },
        port_config: { mode: "ports", ports: [443, 8443, 51820] },
        update_at: 1735003201.5,
      },
      {
        id: "nat6-pwr-workstation-all",
        enable: true,
        remark: "Build Workstation Open Test Exposure",
        wan_link_id: WAN_FIBER_ID,
        l4_protocols: [6, 17],
        lan_target: { t: "device", device_ids: [DEV_WORKSTATION] },
        port_config: { mode: "all" },
        update_at: 1735003202.5,
      },
      {
        id: "nat6-pwr-router-dns",
        enable: true,
        remark: "Router DoT Direct Listener",
        wan_link_id: null,
        l4_protocols: [6],
        lan_target: { t: "local" },
        port_config: { mode: "ports", ports: [853] },
        update_at: 1735003203.5,
      },
      {
        id: "nat6-pwr-raw-host",
        enable: isIncident,
        remark: "Lab IPv6 Telemetry Endpoint",
        wan_link_id: WAN_5G_ID,
        l4_protocols: [6],
        lan_target: { t: "address", ipv6: "2001:db8:300::99" },
        port_config: { mode: "ports", ports: [443, 9443] },
        update_at: 1735003204.5,
      },
    ],
  };
}

// Keep DEV_ONB_MACBOOK referenced cleanly if onboarding scenario adds rules later
void DEV_ONB_MACBOOK;

const stores = new Map<MockScenarioId, ScenarioSecurityStore>();

function currentStore(): ScenarioSecurityStore {
  const id = getMockScenario();
  let store = stores.get(id);
  if (!store) {
    store = createScenarioStore(id);
    stores.set(id, store);
  }
  return store;
}

subscribeMockScenario(() => {
  void queryClient.invalidateQueries({ queryKey: queryKeys.security.all });
});

function nextRevision(prev?: number) {
  const nowSec = Date.now() / 1000;
  return prev !== undefined && nowSec <= prev ? prev + 0.001 : nowSec;
}

let mockSeq = 1;
function mockId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${mockSeq++}`;
}

const DYNAMIC_NAT_START = 32768;
const DYNAMIC_NAT_END = 60999;

export const networkSecurityMockHandlers = [
  // Firewall Blacklists
  http.get("/api/v1/firewall/blacklists", async () => {
    await delay(65);
    return HttpResponse.json({ data: structuredClone(currentStore().blacklists) });
  }),

  http.post("/api/v1/firewall/blacklists", async ({ request }) => {
    await delay(90);
    const body = (await request.json()) as FirewallBlacklistConfig;
    const created: FirewallBlacklistConfig = {
      ...structuredClone(body),
      id: mockId("bl"),
      update_at: nextRevision(),
    };
    currentStore().blacklists.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.put("/api/v1/firewall/blacklists/:id", async ({ params, request }) => {
    await delay(90);
    const id = String(params.id);
    const body = (await request.json()) as FirewallBlacklistConfig;
    const store = currentStore();
    const idx = store.blacklists.findIndex((item) => item.id === id);
    if (idx < 0) {
      return HttpResponse.json({ error_id: "firewall.not_found" }, { status: 404 });
    }
    const existing = store.blacklists[idx]!;
    if (
      existing.update_at !== undefined &&
      body.update_at !== undefined &&
      Math.abs(existing.update_at - body.update_at) > 1e-6
    ) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: FirewallBlacklistConfig = {
      ...structuredClone(body),
      id,
      update_at: nextRevision(existing.update_at),
    };
    store.blacklists[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/firewall/blacklists/:id", async ({ params }) => {
    await delay(80);
    const id = String(params.id);
    const store = currentStore();
    store.blacklists = store.blacklists.filter((item) => item.id !== id);
    return new HttpResponse(null, { status: 204 });
  }),

  // Static NAT v4
  http.get("/api/v1/nat/static_mappings/v4", async () => {
    await delay(65);
    return HttpResponse.json({ data: structuredClone(currentStore().nat4) });
  }),

  http.get("/api/v1/nat/static_mappings/v4/check-conflict", async ({ request }) => {
    await delay(75);
    const url = new URL(request.url);
    const wanPort = Number(url.searchParams.get("wan_port"));
    const protocols = (url.searchParams.get("protocols") ?? "")
      .split(",")
      .map(Number)
      .filter((n) => n === 6 || n === 17);
    if (!Number.isInteger(wanPort) || wanPort < 1 || wanPort > 65535 || protocols.length === 0) {
      return HttpResponse.json({ error_id: "static_nat.invalid_port" }, { status: 400 });
    }
    const inDynamicRange = wanPort >= DYNAMIC_NAT_START && wanPort <= DYNAMIC_NAT_END;
    const response: PortConflictCheckResponse = inDynamicRange
      ? {
          conflict: true,
          port: wanPort,
          protocol: protocols[0]!,
          iface_name: "ppp1",
          start: DYNAMIC_NAT_START,
          end: DYNAMIC_NAT_END,
        }
      : { conflict: false };
    return HttpResponse.json({ data: response });
  }),

  http.post("/api/v1/nat/static_mappings/v4", async ({ request }) => {
    await delay(95);
    const body = (await request.json()) as StaticNatMappingV4ConfigView;
    const created: StaticNatMappingV4ConfigView = {
      ...structuredClone(body),
      id: mockId("nat4"),
      update_at: nextRevision(),
    };
    currentStore().nat4.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.put("/api/v1/nat/static_mappings/v4/:id", async ({ params, request }) => {
    await delay(95);
    const id = String(params.id);
    const body = (await request.json()) as StaticNatMappingV4ConfigView;
    const store = currentStore();
    const idx = store.nat4.findIndex((item) => item.id === id);
    if (idx < 0) {
      return HttpResponse.json({ error_id: "static_nat.not_found" }, { status: 404 });
    }
    const existing = store.nat4[idx]!;
    if (
      existing.update_at !== undefined &&
      body.update_at !== undefined &&
      Math.abs(existing.update_at - body.update_at) > 1e-6
    ) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: StaticNatMappingV4ConfigView = {
      ...structuredClone(body),
      id,
      update_at: nextRevision(existing.update_at),
    };
    store.nat4[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/nat/static_mappings/v4/:id", async ({ params }) => {
    await delay(80);
    const id = String(params.id);
    const store = currentStore();
    store.nat4 = store.nat4.filter((item) => item.id !== id);
    return new HttpResponse(null, { status: 204 });
  }),

  // Static NAT v6
  http.get("/api/v1/nat/static_mappings/v6", async () => {
    await delay(65);
    return HttpResponse.json({ data: structuredClone(currentStore().nat6) });
  }),

  http.post("/api/v1/nat/static_mappings/v6", async ({ request }) => {
    await delay(95);
    const body = (await request.json()) as StaticNatMappingV6ConfigView;
    const created: StaticNatMappingV6ConfigView = {
      ...structuredClone(body),
      id: mockId("nat6"),
      update_at: nextRevision(),
    };
    currentStore().nat6.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.put("/api/v1/nat/static_mappings/v6/:id", async ({ params, request }) => {
    await delay(95);
    const id = String(params.id);
    const body = (await request.json()) as StaticNatMappingV6ConfigView;
    const store = currentStore();
    const idx = store.nat6.findIndex((item) => item.id === id);
    if (idx < 0) {
      return HttpResponse.json({ error_id: "static_nat.not_found" }, { status: 404 });
    }
    const existing = store.nat6[idx]!;
    if (
      existing.update_at !== undefined &&
      body.update_at !== undefined &&
      Math.abs(existing.update_at - body.update_at) > 1e-6
    ) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: StaticNatMappingV6ConfigView = {
      ...structuredClone(body),
      id,
      update_at: nextRevision(existing.update_at),
    };
    store.nat6[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/nat/static_mappings/v6/:id", async ({ params }) => {
    await delay(80);
    const id = String(params.id);
    const store = currentStore();
    store.nat6 = store.nat6.filter((item) => item.id !== id);
    return new HttpResponse(null, { status: 204 });
  }),
];
