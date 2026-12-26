import { delay, http, HttpResponse } from "msw";
import type {
  CheckChainDnsResult,
  DNSRedirectRule,
  DNSRuleConfig,
  DnsServiceStatus,
  DnsUpstreamConfig,
  DynamicDnsRedirectBatch,
  FlowDnsStatus,
  LandscapeDnsRecordType,
  LandscapeRecord,
  RuleSource,
} from "@landscape-router/types/api/schemas/index.ts";
import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import {
  getMockScenario,
  subscribeMockScenario,
  type MockScenarioId,
} from "./scenarios";

interface ScenarioDnsStore {
  upstreams: DnsUpstreamConfig[];
  rules: DNSRuleConfig[];
  redirects: DNSRedirectRule[];
  dynamic: DynamicDnsRedirectBatch[] | null;
  dynamicError500: boolean;
  service: DnsServiceStatus;
  flowStatuses: FlowDnsStatus[];
  cache: Map<string, LandscapeRecord[]>;
}

const UPSTREAM_DOH_GLOBAL = "20000000-0000-4000-8000-000000000001";
const UPSTREAM_DOT_DOMESTIC = "20000000-0000-4000-8000-000000000002";
const UPSTREAM_DOQ_MEDIA = "20000000-0000-4000-8000-000000000003";
const UPSTREAM_PLAIN_ISP = "20000000-0000-4000-8000-000000000004";

const RULE_BASE_TS = 1735000100.25;

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const hex = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0");
  return `${prefix}0000-0000-4000-8000-0000${hex}`.slice(0, 36);
}

function nowMs() {
  return Date.now();
}

function nextUpdateAt(prev?: number): number {
  const candidate = Number((Date.now() / 1000).toFixed(3));
  return prev !== undefined && candidate <= prev ? Number((prev + 0.125).toFixed(3)) : candidate;
}

function createScenarioDnsStore(scenario: MockScenarioId): ScenarioDnsStore {
  const updatedAt = nowMs() - 45_000;

  const baseUpstreams: DnsUpstreamConfig[] = [
    {
      id: UPSTREAM_DOH_GLOBAL,
      remark: "Cloudflare DoH",
      ips: ["1.1.1.1", "1.0.0.1"],
      port: 443,
      mode: { t: "https", domain: "cloudflare-dns.com", http_endpoint: "/dns-query" },
      enable_ip_validation: true,
      update_at: RULE_BASE_TS,
    },
    {
      id: UPSTREAM_DOT_DOMESTIC,
      remark: "AliDNS DoT",
      ips: ["223.5.5.5", "223.6.6.6"],
      port: 853,
      mode: { t: "tls", domain: "dns.alidns.com" },
      enable_ip_validation: true,
      update_at: RULE_BASE_TS + 1,
    },
    {
      id: UPSTREAM_DOQ_MEDIA,
      remark: "AdGuard DoQ",
      ips: ["94.140.14.14"],
      port: 853,
      mode: { t: "quic", domain: "dns.adguard-dns.com" },
      enable_ip_validation: false,
      update_at: RULE_BASE_TS + 2,
    },
    {
      id: UPSTREAM_PLAIN_ISP,
      remark: "ISP Resolver",
      ips: ["198.51.100.53", "2001:db8:53::53"],
      port: 53,
      mode: { t: "plaintext" },
      bind_config: { bind_addr4: "192.0.2.1" },
      enable_ip_validation: null,
      update_at: RULE_BASE_TS + 3,
    },
  ];

  if (scenario === "onboarding") {
    return {
      upstreams: [baseUpstreams[0]!, baseUpstreams[3]!],
      rules: [
        {
          id: "40000000-0000-4000-8000-000000000001",
          name: "Domestic Direct",
          enable: true,
          flow_id: 0,
          index: 10,
          filter: "unfilter",
          qos: null,
          upstream_id: UPSTREAM_PLAIN_ISP,
          source: [{ t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: null, inverse: false }],
          mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
          update_at: RULE_BASE_TS,
        },
        {
          id: "40000000-0000-4000-8000-000000000002",
          name: "Default Catch-all",
          enable: true,
          flow_id: 0,
          index: 100,
          filter: "unfilter",
          qos: null,
          upstream_id: UPSTREAM_DOH_GLOBAL,
          source: [],
          mark: { action: { t: "keep_going" }, flow_id: 0, allow_reuse_port: false },
          update_at: RULE_BASE_TS + 1,
        },
      ],
      redirects: [
        {
          id: "50000000-0000-4000-8000-000000000001",
          remark: "Router Portal",
          enable: true,
          apply_flows: [],
          match_rules: [{ t: "config", match_type: "full", value: "router.home.arpa" }],
          answer_mode: "all_local_ips",
          result_info: [],
          block_metadata_queries: true,
          update_at: RULE_BASE_TS,
        },
      ],
      dynamic: [
        {
          source_id: "gateway",
          scope: "global",
          records: [
            {
              answer_mode: "all_local_ips",
              result_info: [],
              ttl_secs: 60,
              block_metadata_queries: true,
              match_rule: { t: "full" },
            },
          ],
        },
      ],
      dynamicError500: false,
      service: {
        phase: "running",
        running_flows: 1,
        total_flows: 1,
        failed_flows: 0,
        starting_flows: 0,
        idle_flows: 0,
        advertised_doh: null,
      },
      flowStatuses: [
        { flow_id: 0, phase: "running", revision: 4, updated_at: updatedAt, last_error: null },
      ],
      cache: new Map([
        ["0:router.home.arpa:A", [{ name: "router.home.arpa.", rr_type: "A", data: "192.0.2.1", ttl: 60 }]],
      ]),
    };
  }

  if (scenario === "home") {
    return {
      upstreams: [baseUpstreams[0]!, baseUpstreams[1]!, baseUpstreams[3]!],
      rules: [
        {
          id: "40000000-0000-4000-8000-000000000011",
          name: "Domestic Sites",
          enable: true,
          flow_id: 0,
          index: 10,
          filter: "unfilter",
          qos: null,
          upstream_id: UPSTREAM_DOT_DOMESTIC,
          source: [{ t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: null, inverse: false }],
          mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
          update_at: RULE_BASE_TS,
        },
        {
          id: "40000000-0000-4000-8000-000000000012",
          name: "Media Apps",
          enable: true,
          flow_id: 0,
          index: 20,
          filter: "only_ipv4",
          qos: "video",
          upstream_id: UPSTREAM_DOH_GLOBAL,
          source: [
            { t: "config", match_type: "domain", value: "media.example.org" },
            { t: "geo_key", name: "geosite.dat", key: "streaming", attribute_key: null, inverse: false },
          ],
          mark: { action: { t: "redirect" }, flow_id: 102, allow_reuse_port: false },
          update_at: RULE_BASE_TS + 1,
        },
        {
          id: "40000000-0000-4000-8000-000000000013",
          name: "Fallback DoH",
          enable: true,
          flow_id: 0,
          index: 100,
          filter: "unfilter",
          qos: null,
          upstream_id: UPSTREAM_DOH_GLOBAL,
          source: [],
          mark: { action: { t: "keep_going" }, flow_id: 0, allow_reuse_port: false },
          update_at: RULE_BASE_TS + 2,
        },
        {
          id: "40000000-0000-4000-8000-000000000014",
          name: "Media Lane Default",
          enable: true,
          flow_id: 102,
          index: 10,
          filter: "only_ipv4",
          qos: null,
          upstream_id: UPSTREAM_DOH_GLOBAL,
          source: [],
          mark: { action: { t: "keep_going" }, flow_id: 102, allow_reuse_port: false },
          update_at: RULE_BASE_TS + 3,
        },
        {
          id: "40000000-0000-4000-8000-000000000015",
          name: "Legacy archive domains",
          enable: true,
          flow_id: 110,
          index: 10,
          filter: "unfilter",
          qos: null,
          upstream_id: UPSTREAM_DOH_GLOBAL,
          source: [{ t: "config", match_type: "domain", value: "archive.example.org" }],
          mark: { action: { t: "redirect" }, flow_id: 112, allow_reuse_port: false },
          update_at: RULE_BASE_TS + 4,
        },
      ],
      redirects: [
        {
          id: "50000000-0000-4000-8000-000000000011",
          remark: "Home NAS Split-Horizon",
          enable: true,
          apply_flows: [],
          match_rules: [{ t: "config", match_type: "full", value: "nas.home.arpa" }],
          answer_mode: "static_ips",
          result_info: ["192.0.2.20", "2001:db8::20"],
          block_metadata_queries: false,
          update_at: RULE_BASE_TS,
        },
        {
          id: "50000000-0000-4000-8000-000000000012",
          remark: "Telemetry Block",
          enable: true,
          apply_flows: [0],
          match_rules: [
            { t: "config", match_type: "domain", value: "ads.example" },
            { t: "config", match_type: "plain", value: "telemetry-pixel" },
          ],
          answer_mode: "static_ips",
          result_info: [],
          block_metadata_queries: true,
          update_at: RULE_BASE_TS + 1,
        },
      ],
      dynamic: [
        {
          source_id: "gateway",
          scope: "global",
          records: [
            {
              answer_mode: "all_local_ips",
              result_info: [],
              ttl_secs: 60,
              block_metadata_queries: true,
              match_rule: { t: "full" },
            },
          ],
        },
      ],
      dynamicError500: false,
      service: {
        phase: "running",
        running_flows: 2,
        total_flows: 2,
        failed_flows: 0,
        starting_flows: 0,
        idle_flows: 0,
        advertised_doh: { listen_port: 6053, http_endpoint: "/dns-query" },
      },
      flowStatuses: [
        { flow_id: 0, phase: "running", revision: 9, updated_at: updatedAt, last_error: null },
        { flow_id: 102, phase: "running", revision: 3, updated_at: updatedAt, last_error: null },
      ],
      cache: new Map([
        ["0:media.example.org:A", [{ name: "media.example.org.", rr_type: "A", data: "203.0.113.27", ttl: 118 }]],
      ]),
    };
  }

  if (scenario === "incident") {
    return {
      upstreams: baseUpstreams,
      rules: [
        {
          id: "40000000-0000-4000-8000-000000000021",
          name: "Catch-all Early Override",
          enable: true,
          flow_id: 0,
          index: 10,
          filter: "unfilter",
          qos: null,
          upstream_id: UPSTREAM_PLAIN_ISP,
          source: [],
          mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
          update_at: RULE_BASE_TS,
        },
        {
          id: "40000000-0000-4000-8000-000000000022",
          name: "Dev API Override",
          enable: true,
          flow_id: 0,
          index: 20,
          filter: "only_ipv4",
          qos: null,
          upstream_id: UPSTREAM_DOH_GLOBAL,
          source: [{ t: "config", match_type: "domain", value: "dev.example.com" }],
          mark: { action: { t: "redirect" }, flow_id: 104, allow_reuse_port: false },
          update_at: RULE_BASE_TS + 1,
        },
        {
          id: "40000000-0000-4000-8000-000000000023",
          name: "Media Fallback",
          enable: true,
          flow_id: 102,
          index: 10,
          filter: "only_ipv4",
          qos: null,
          upstream_id: UPSTREAM_DOQ_MEDIA,
          source: [],
          mark: { action: { t: "keep_going" }, flow_id: 102, allow_reuse_port: false },
          update_at: RULE_BASE_TS + 2,
        },
      ],
      redirects: [
        {
          id: "50000000-0000-4000-8000-000000000021",
          remark: "Emergency Ad Sinkhole",
          enable: true,
          apply_flows: [],
          match_rules: [{ t: "config", match_type: "domain", value: "ads.example" }],
          answer_mode: "static_ips",
          result_info: [],
          block_metadata_queries: true,
          update_at: RULE_BASE_TS,
        },
      ],
      dynamic: null,
      dynamicError500: true,
      service: {
        phase: "degraded",
        running_flows: 1,
        total_flows: 2,
        failed_flows: 1,
        starting_flows: 0,
        idle_flows: 0,
        advertised_doh: { listen_port: 6053, http_endpoint: "/dns-query" },
      },
      flowStatuses: [
        { flow_id: 0, phase: "running", revision: 12, updated_at: updatedAt, last_error: null },
        {
          flow_id: 102,
          phase: "failed",
          revision: 5,
          updated_at: updatedAt,
          last_error: "upstream QUIC handshake timed out",
        },
      ],
      cache: new Map(),
    };
  }

  // Default "power" (and "sample") scenario
  return {
    upstreams: baseUpstreams,
    rules: [
      {
        id: "40000000-0000-4000-8000-000000000101",
        name: "Domestic Fast Path",
        enable: true,
        flow_id: 0,
        index: 10,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_DOT_DOMESTIC,
        source: [
          { t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: null, inverse: false },
          { t: "config", match_type: "domain", value: "cdn.example.net" },
        ],
        mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
        update_at: RULE_BASE_TS,
      },
      {
        id: "40000000-0000-4000-8000-000000000102",
        name: "Media & Streaming",
        enable: true,
        flow_id: 0,
        index: 20,
        filter: "only_ipv4",
        qos: "video",
        upstream_id: UPSTREAM_DOQ_MEDIA,
        source: [
          { t: "geo_key", name: "geosite.dat", key: "streaming", attribute_key: null, inverse: false },
          { t: "config", match_type: "domain", value: "media.example.org" },
        ],
        mark: { action: { t: "redirect" }, flow_id: 102, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 1,
      },
      {
        id: "40000000-0000-4000-8000-000000000103",
        name: "Dev & Registry",
        enable: true,
        flow_id: 0,
        index: 30,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_DOH_GLOBAL,
        source: [
          { t: "config", match_type: "domain", value: "dev.example.com" },
          { t: "config", match_type: "full", value: "api.example.com" },
          { t: "config", match_type: "regex", value: "^pkg-[0-9]+\\.example\\.org$" },
        ],
        mark: { action: { t: "redirect" }, flow_id: 104, allow_reuse_port: true },
        update_at: RULE_BASE_TS + 2,
      },
      {
        id: "40000000-0000-4000-8000-000000000104",
        name: "Legacy ISP Fallback",
        enable: false,
        flow_id: 0,
        index: 80,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_PLAIN_ISP,
        source: [{ t: "config", match_type: "plain", value: "isp-portal" }],
        mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 3,
      },
      {
        id: "40000000-0000-4000-8000-000000000105",
        name: "Global DoH Catch-all",
        enable: true,
        flow_id: 0,
        index: 100,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_DOH_GLOBAL,
        source: [],
        mark: { action: { t: "keep_going" }, flow_id: 0, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 4,
      },
      {
        id: "40000000-0000-4000-8000-000000000106",
        name: "Media IPv4 Guard",
        enable: true,
        flow_id: 102,
        index: 10,
        filter: "only_ipv4",
        qos: "video",
        upstream_id: UPSTREAM_DOQ_MEDIA,
        source: [{ t: "config", match_type: "domain", value: "media.example.org" }],
        mark: { action: { t: "keep_going" }, flow_id: 102, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 5,
      },
      {
        id: "40000000-0000-4000-8000-000000000107",
        name: "Media Duplicate Override",
        enable: true,
        flow_id: 102,
        index: 20,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_DOH_GLOBAL,
        source: [{ t: "config", match_type: "domain", value: "media.example.org" }],
        mark: { action: { t: "keep_going" }, flow_id: 102, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 6,
      },
      {
        id: "40000000-0000-4000-8000-000000000108",
        name: "Media Catch-all",
        enable: true,
        flow_id: 102,
        index: 100,
        filter: "only_ipv4",
        qos: null,
        upstream_id: UPSTREAM_DOH_GLOBAL,
        source: [],
        mark: { action: { t: "keep_going" }, flow_id: 102, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 7,
      },
      {
        id: "40000000-0000-4000-8000-000000000109",
        name: "Work Primary Resolver",
        enable: true,
        flow_id: 104,
        index: 10,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_DOH_GLOBAL,
        source: [],
        mark: { action: { t: "keep_going" }, flow_id: 104, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 8,
      },
      {
        id: "40000000-0000-4000-8000-000000000210",
        name: "Studio preview route",
        enable: true,
        flow_id: 0,
        index: 15,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_DOH_GLOBAL,
        source: [{ t: "config", match_type: "full", value: "studio-preview.example.net" }],
        mark: { action: { t: "redirect" }, flow_id: 210, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 20,
      },
      {
        id: "40000000-0000-4000-8000-000000000218",
        name: "Import pending channel configuration",
        enable: false,
        flow_id: 218,
        index: 10,
        filter: "unfilter",
        qos: null,
        upstream_id: UPSTREAM_DOH_GLOBAL,
        source: [{ t: "config", match_type: "full", value: "import.example.net" }],
        mark: { action: { t: "redirect" }, flow_id: 219, allow_reuse_port: false },
        update_at: RULE_BASE_TS + 21,
      },
    ],
    redirects: [
      {
        id: "50000000-0000-4000-8000-000000000101",
        remark: "LAN NAS Split-DNS",
        enable: true,
        apply_flows: [],
        match_rules: [
          { t: "config", match_type: "full", value: "nas.home.arpa" },
          { t: "config", match_type: "domain", value: "lab.home.arpa" },
        ],
        answer_mode: "static_ips",
        result_info: ["192.0.2.20", "2001:db8::20"],
        block_metadata_queries: false,
        update_at: RULE_BASE_TS,
      },
      {
        id: "50000000-0000-4000-8000-000000000102",
        remark: "Router Web & Gateway",
        enable: true,
        apply_flows: [],
        match_rules: [{ t: "config", match_type: "full", value: "router.home.arpa" }],
        answer_mode: "all_local_ips",
        result_info: [],
        block_metadata_queries: true,
        update_at: RULE_BASE_TS + 1,
      },
      {
        id: "50000000-0000-4000-8000-000000000103",
        remark: "Tracker Sinkhole",
        enable: true,
        apply_flows: [0, 102],
        match_rules: [
          { t: "config", match_type: "domain", value: "ads.example" },
          { t: "geo_key", name: "geosite.dat", key: "category-ads-all", attribute_key: null, inverse: false },
        ],
        answer_mode: "static_ips",
        result_info: [],
        block_metadata_queries: true,
        update_at: RULE_BASE_TS + 2,
      },
    ],
    dynamic: [],
    dynamicError500: false,
    service: {
      phase: "running",
      running_flows: 3,
      total_flows: 3,
      failed_flows: 0,
      starting_flows: 0,
      idle_flows: 0,
      advertised_doh: { listen_port: 6053, http_endpoint: "/dns-query" },
    },
    flowStatuses: [
      { flow_id: 0, phase: "running", revision: 18, updated_at: updatedAt, last_error: null },
      { flow_id: 102, phase: "running", revision: 7, updated_at: updatedAt, last_error: null },
      { flow_id: 104, phase: "running", revision: 4, updated_at: updatedAt, last_error: null },
    ],
    cache: new Map([
      ["0:dev.example.com:A", [{ name: "dev.example.com.", rr_type: "A", data: "203.0.113.91", ttl: 145 }]],
      ["0:cdn.example.net:A", [{ name: "cdn.example.net.", rr_type: "A", data: "198.51.100.44", ttl: 210 }]],
      ["102:media.example.org:A", [{ name: "media.example.org.", rr_type: "A", data: "203.0.113.27", ttl: 88 }]],
    ]),
  };
}

let activeScenario: MockScenarioId = getMockScenario();
let store: ScenarioDnsStore = createScenarioDnsStore(activeScenario);

subscribeMockScenario((next) => {
  activeScenario = next;
  store = createScenarioDnsStore(next);
  void queryClient.invalidateQueries({ queryKey: queryKeys.dns.all });
});

function ensureStore(): ScenarioDnsStore {
  const current = getMockScenario();
  if (current !== activeScenario) {
    activeScenario = current;
    store = createScenarioDnsStore(current);
  }
  return store;
}

export function deleteMockFlowDnsRules(flowId: number) {
  const store = ensureStore();
  store.rules = store.rules.filter((rule) => rule.flow_id !== flowId);
  store.flowStatuses = store.flowStatuses.filter((status) => status.flow_id !== flowId);
  for (const key of store.cache.keys()) {
    if (key.startsWith(`${flowId}:`)) store.cache.delete(key);
  }
}


function sourceMatchesDomain(domain: string, source: RuleSource): boolean {
  const host = domain.trim().toLowerCase().replace(/\.+$/, "");
  if (source.t === "geo_key") {
    const key = source.key.trim().toLowerCase();
    const matched =
      (key === "cn" && (host.endsWith(".cn") || host.includes("cdn.example.net"))) ||
      (key === "streaming" && host.includes("media")) ||
      (key.includes("ads") && host.includes("ads"));
    return source.inverse ? !matched : matched;
  }
  const value = source.value.trim();
  switch (source.match_type) {
    case "full":
      return host === value.toLowerCase().replace(/\.+$/, "");
    case "domain": {
      const suffix = value.toLowerCase().replace(/\.+$/, "");
      return host === suffix || host.endsWith(`.${suffix}`);
    }
    case "plain":
      return host.includes(value.toLowerCase());
    case "regex":
      try {
        return new RegExp(value).test(host);
      } catch {
        return false;
      }
  }
}

function synthesizeRecord(domain: string, recordType: LandscapeDnsRecordType, ip?: string): LandscapeRecord {
  const fqdn = domain.endsWith(".") ? domain : `${domain}.`;
  if (recordType === "AAAA") {
    return { name: fqdn, rr_type: "AAAA", data: ip ?? "2001:db8:200::44", ttl: 120 };
  }
  if (recordType === "HTTPS") {
    return { name: fqdn, rr_type: "HTTPS", data: `1 . alpn="h3,h2" ipv4hint=${ip ?? "203.0.113.44"}`, ttl: 120 };
  }
  return { name: fqdn, rr_type: "A", data: ip ?? "203.0.113.44", ttl: 120 };
}

function evaluateMockCheck(
  current: ScenarioDnsStore,
  domain: string,
  flowId: number,
  recordType: LandscapeDnsRecordType,
  applyFilter: boolean,
): CheckChainDnsResult {
  if (current.service.phase === "stopped") {
    return {};
  }
  const normalized = domain.trim().toLowerCase().replace(/\.+$/, "");
  const cacheKey = `${flowId}:${normalized}:${recordType}`;
  const cached = current.cache.get(cacheKey);

  // 1. Evaluate enabled static redirects first
  for (const redirect of current.redirects) {
    if (!redirect.enable) continue;
    if (redirect.apply_flows.length > 0 && !redirect.apply_flows.includes(flowId)) continue;
    if (redirect.match_rules.some((src) => sourceMatchesDomain(normalized, src))) {
      let records: LandscapeRecord[] = [];
      if (redirect.answer_mode === "all_local_ips") {
        records = [synthesizeRecord(normalized, recordType, recordType === "AAAA" ? "2001:db8::1" : "192.0.2.1")];
      } else if (redirect.result_info.length > 0) {
        const matchingIps = redirect.result_info.filter((ip) =>
          recordType === "AAAA" ? ip.includes(":") : !ip.includes(":"),
        );
        records = matchingIps.map((ip) => synthesizeRecord(normalized, recordType, ip));
      }
      return {
        redirect_id: redirect.id,
        records,
        cache_records: cached,
        query_filtered: false,
      };
    }
  }

  // 2. Evaluate enabled DNS rules in index order for this flow
  const flowRules = current.rules
    .filter((r) => r.enable && r.flow_id === flowId)
    .sort((a, b) => a.index - b.index);

  const matched = flowRules.find(
    (rule) => rule.source.length === 0 || rule.source.some((src) => sourceMatchesDomain(normalized, src)),
  );
  if (!matched) {
    return {};
  }

  const queryFiltered =
    (matched.filter === "only_ipv4" && recordType === "AAAA") ||
    (matched.filter === "only_ipv6" && recordType === "A");

  const baseRecords = cached ?? [
    synthesizeRecord(
      normalized,
      recordType,
      normalized.includes("cdn") ? "198.51.100.44" : normalized.includes("media") ? "203.0.113.27" : "203.0.113.91",
    ),
  ];

  const records = applyFilter && queryFiltered ? [] : baseRecords;
  const cacheRecords = cached ? (applyFilter && queryFiltered ? [] : cached) : undefined;

  return {
    rule_id: matched.id,
    rule_filter: matched.filter,
    query_filtered: queryFiltered,
    records,
    cache_records: cacheRecords,
  };
}

export const networkDnsMockHandlers = [
  // Upstreams CRUD
  http.get("/api/v1/dns/upstreams", async () => {
    await delay(50);
    return HttpResponse.json({ data: structuredClone(ensureStore().upstreams) });
  }),

  http.post("/api/v1/dns/upstreams", async ({ request }) => {
    await delay(80);
    const current = ensureStore();
    const payload = (await request.json()) as DnsUpstreamConfig;
    const created: DnsUpstreamConfig = {
      ...payload,
      id: makeId("2000"),
      update_at: nextUpdateAt(),
    };
    current.upstreams.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.post("/api/v1/dns/upstreams/batch", async ({ request }) => {
    await delay(80);
    const current = ensureStore();
    const rows = (await request.json()) as DnsUpstreamConfig[];
    for (const row of rows) {
      current.upstreams.push({ ...row, id: makeId("2000"), update_at: nextUpdateAt() });
    }
    return HttpResponse.json({ data: null });
  }),

  http.put("/api/v1/dns/upstreams/:id", async ({ params, request }) => {
    await delay(80);
    const current = ensureStore();
    const id = String(params.id);
    const idx = current.upstreams.findIndex((u) => u.id === id);
    if (idx === -1) return HttpResponse.json({ error_id: "dns_upstream.not_found" }, { status: 404 });
    const existing = current.upstreams[idx]!;
    const payload = (await request.json()) as DnsUpstreamConfig;
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: DnsUpstreamConfig = {
      ...payload,
      id: existing.id,
      update_at: nextUpdateAt(existing.update_at),
    };
    current.upstreams[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/dns/upstreams/:id", async ({ params }) => {
    await delay(70);
    const current = ensureStore();
    const id = String(params.id);
    current.upstreams = current.upstreams.filter((u) => u.id !== id);
    return HttpResponse.json({ data: null });
  }),

  // Rules CRUD
  http.get("/api/v1/dns/rules", async () => {
    await delay(50);
    return HttpResponse.json({ data: structuredClone(ensureStore().rules) });
  }),

  http.post("/api/v1/dns/rules", async ({ request }) => {
    await delay(80);
    const current = ensureStore();
    const payload = (await request.json()) as DNSRuleConfig;
    if (current.rules.some((r) => r.flow_id === payload.flow_id && r.index === payload.index)) {
      return HttpResponse.json(
        {
          error_id: "dns_rule.index_conflict",
          message: `DNS rule priority ${payload.index} is already in use in flow ${payload.flow_id}`,
          args: { flow_id: payload.flow_id, index: payload.index },
        },
        { status: 409 },
      );
    }
    const created: DNSRuleConfig = {
      ...payload,
      id: makeId("4000"),
      update_at: nextUpdateAt(),
    };
    current.rules.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.post("/api/v1/dns/rules/batch", async ({ request }) => {
    await delay(80);
    const current = ensureStore();
    const rows = (await request.json()) as DNSRuleConfig[];
    const seen = new Set(current.rules.map((r) => `${r.flow_id}:${r.index}`));
    for (const row of rows) {
      const key = `${row.flow_id}:${row.index}`;
      if (seen.has(key)) {
        return HttpResponse.json(
          {
            error_id: "dns_rule.index_conflict",
            message: `DNS rule priority ${row.index} is already in use in flow ${row.flow_id}`,
            args: { flow_id: row.flow_id, index: row.index },
          },
          { status: 409 },
        );
      }
      seen.add(key);
    }
    for (const row of rows) {
      current.rules.push({ ...row, id: makeId("4000"), update_at: nextUpdateAt() });
    }
    return HttpResponse.json({ data: null });
  }),

  http.put("/api/v1/dns/rules/:id", async ({ params, request }) => {
    await delay(80);
    const current = ensureStore();
    const id = String(params.id);
    const idx = current.rules.findIndex((r) => r.id === id);
    if (idx === -1) return HttpResponse.json({ error_id: "dns_rule.not_found" }, { status: 404 });
    const existing = current.rules[idx]!;
    const payload = (await request.json()) as DNSRuleConfig;
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    if (payload.flow_id !== existing.flow_id) {
      return HttpResponse.json({ error_id: "dns_rule.cannot_change_flow" }, { status: 400 });
    }
    if (
      payload.index !== existing.index
      && current.rules.some((r) => r.id !== existing.id && r.flow_id === payload.flow_id && r.index === payload.index)
    ) {
      return HttpResponse.json(
        {
          error_id: "dns_rule.index_conflict",
          message: `DNS rule priority ${payload.index} is already in use in flow ${payload.flow_id}`,
          args: { flow_id: payload.flow_id, index: payload.index },
        },
        { status: 409 },
      );
    }
    const updated: DNSRuleConfig = {
      ...payload,
      id: existing.id,
      update_at: nextUpdateAt(existing.update_at),
    };
    current.rules[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/dns/rules/:id", async ({ params }) => {
    await delay(70);
    const current = ensureStore();
    const id = String(params.id);
    current.rules = current.rules.filter((r) => r.id !== id);
    return HttpResponse.json({ data: null });
  }),

  // Redirects CRUD + Dynamic Redirects
  http.get("/api/v1/dns/redirects", async () => {
    await delay(50);
    return HttpResponse.json({ data: structuredClone(ensureStore().redirects) });
  }),

  http.get("/api/v1/dns/redirects/dynamic", async () => {
    await delay(50);
    const current = ensureStore();
    if (current.dynamicError500 || current.dynamic === null) {
      return HttpResponse.json(
        { error_id: "dns_redirect.dynamic_serialize_error", message: "DynamicDnsMatch serialization unavailable on 0.29.2" },
        { status: 500 },
      );
    }
    return HttpResponse.json({ data: structuredClone(current.dynamic) });
  }),

  http.post("/api/v1/dns/redirects", async ({ request }) => {
    await delay(80);
    const current = ensureStore();
    const payload = (await request.json()) as DNSRedirectRule;
    const created: DNSRedirectRule = {
      ...payload,
      id: makeId("5000"),
      update_at: nextUpdateAt(),
    };
    current.redirects.push(created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.post("/api/v1/dns/redirects/batch", async ({ request }) => {
    await delay(80);
    const current = ensureStore();
    const rows = (await request.json()) as DNSRedirectRule[];
    for (const row of rows) {
      current.redirects.push({ ...row, id: makeId("5000"), update_at: nextUpdateAt() });
    }
    return HttpResponse.json({ data: null });
  }),

  http.put("/api/v1/dns/redirects/:id", async ({ params, request }) => {
    await delay(80);
    const current = ensureStore();
    const id = String(params.id);
    const idx = current.redirects.findIndex((r) => r.id === id);
    if (idx === -1) return HttpResponse.json({ error_id: "dns_redirect.not_found" }, { status: 404 });
    const existing = current.redirects[idx]!;
    const payload = (await request.json()) as DNSRedirectRule;
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: DNSRedirectRule = {
      ...payload,
      id: existing.id,
      update_at: nextUpdateAt(existing.update_at),
    };
    current.redirects[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/dns/redirects/:id", async ({ params }) => {
    await delay(70);
    const current = ensureStore();
    const id = String(params.id);
    current.redirects = current.redirects.filter((r) => r.id !== id);
    return HttpResponse.json({ data: null });
  }),

  // Service Lifecycle, Flow Statuses, Read-Only Check & Cache Control
  http.get("/api/v1/dns/service", async () => {
    await delay(40);
    return HttpResponse.json({ data: structuredClone(ensureStore().service) });
  }),

  http.post("/api/v1/dns/service", async () => {
    await delay(100);
    const current = ensureStore();
    const flowCount = Math.max(1, current.flowStatuses.length);
    current.service = {
      ...current.service,
      phase: "running",
      running_flows: flowCount,
      total_flows: flowCount,
      failed_flows: 0,
      starting_flows: 0,
      idle_flows: 0,
    };
    current.flowStatuses = current.flowStatuses.map((status) => ({
      ...status,
      phase: "running",
      revision: status.revision + 1,
      updated_at: nowMs(),
      last_error: null,
    }));
    return HttpResponse.json({ data: null });
  }),

  http.delete("/api/v1/dns/service", async () => {
    await delay(100);
    const current = ensureStore();
    current.service = {
      ...current.service,
      phase: "stopped",
      running_flows: 0,
      failed_flows: 0,
      starting_flows: 0,
      idle_flows: 0,
    };
    current.flowStatuses = current.flowStatuses.map((status) => ({
      ...status,
      phase: "stopped",
      revision: status.revision + 1,
      updated_at: nowMs(),
    }));
    return HttpResponse.json({ data: null });
  }),

  http.get("/api/v1/dns/service/flows", async () => {
    await delay(40);
    return HttpResponse.json({ data: structuredClone(ensureStore().flowStatuses) });
  }),

  http.get("/api/v1/dns/service/check", async ({ request }) => {
    await delay(75);
    const sp = new URL(request.url).searchParams;
    const domain = sp.get("domain") ?? "";
    const flowId = Number(sp.get("flow_id") ?? "0") || 0;
    const recordType = (sp.get("record_type") as LandscapeDnsRecordType | null) ?? "A";
    const applyFilter = sp.get("apply_filter") !== "false";
    const result = evaluateMockCheck(ensureStore(), domain, flowId, recordType, applyFilter);
    return HttpResponse.json({ data: result });
  }),

  http.delete("/api/v1/dns/service/cache", async ({ request }) => {
    await delay(90);
    const current = ensureStore();
    const sp = new URL(request.url).searchParams;
    const domain = (sp.get("domain") ?? "").trim().toLowerCase().replace(/\.+$/, "");
    const flowId = Number(sp.get("flow_id") ?? "0") || 0;
    const recordType = (sp.get("record_type") as LandscapeDnsRecordType | null) ?? "A";
    const applyFilter = sp.get("apply_filter") !== "false";
    current.cache.delete(`${flowId}:${domain}:${recordType}`);
    const result = evaluateMockCheck(current, domain, flowId, recordType, applyFilter);
    return HttpResponse.json({ data: result });
  }),

  http.post("/api/v1/dns/service/cache/refresh", async ({ request }) => {
    await delay(120);
    const current = ensureStore();
    const sp = new URL(request.url).searchParams;
    const domain = (sp.get("domain") ?? "").trim().toLowerCase().replace(/\.+$/, "");
    const flowId = Number(sp.get("flow_id") ?? "0") || 0;
    const recordType = (sp.get("record_type") as LandscapeDnsRecordType | null) ?? "A";
    const applyFilter = sp.get("apply_filter") !== "false";
    const refreshed = [synthesizeRecord(domain, recordType, recordType === "AAAA" ? "2001:db8:200::99" : "203.0.113.99")];
    current.cache.set(`${flowId}:${domain}:${recordType}`, refreshed);
    const result = evaluateMockCheck(current, domain, flowId, recordType, applyFilter);
    return HttpResponse.json({ data: result });
  }),

];
