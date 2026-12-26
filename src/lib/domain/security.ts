import type {
  FirewallBlacklistConfig, StaticNatMappingV4ConfigView, StaticNatMappingV6ConfigView,
} from "@landscape-router/types/api/schemas/index.ts";
import { z } from "zod";
import { mergePreservingUnknown } from "./concurrency.ts";
import { type ConfigEdit, geoReference, ipNetwork, portNumber, prepareConfig } from "./policy.ts";

interface SecurityReadings {
  blacklists: FirewallBlacklistConfig[];
  nat4: StaticNatMappingV4ConfigView[];
  nat6: StaticNatMappingV6ConfigView[];
}

function mapping(config: StaticNatMappingV4ConfigView | StaticNatMappingV6ConfigView) {
  return {
    wanLinkId: config.wan_link_id ?? null, target: config.lan_target ?? null,
    tcp: config.l4_protocols.includes(6), udp: config.l4_protocols.includes(17),
  };
}

export function buildSecurityBundle({ blacklists, nat4, nat6 }: SecurityReadings) {
  return {
    blacklists: blacklists.map((config) => ({
      config,
      networks: config.source.flatMap((src) => src.t === "config" ? [`${src.ip}/${src.prefix}`] : []),
      geo: config.source.filter((src) => src.t === "geo_key"),
    })),
    nat4: nat4.map((config) => ({
      ...mapping(config), config, pairs: [...config.mapping_pair_ports].sort((a, b) => a.wan_port - b.wan_port),
    })),
    nat6: nat6.map((config) => ({
      ...mapping(config), config, ports: config.port_config.mode === "all"
        ? "all" as const : [...config.port_config.ports].sort((a, b) => a - b),
    })),
  };
}

export function buildBlacklistDraft(original?: FirewallBlacklistConfig): FirewallBlacklistConfig {
  return original ? mergePreservingUnknown(original, {}) : { enable: false, remark: "", source: [] };
}

export function buildNatV4Draft(original?: StaticNatMappingV4ConfigView): StaticNatMappingV4ConfigView {
  return original ? mergePreservingUnknown(original, {})
    : { enable: false, remark: "", l4_protocols: [], mapping_pair_ports: [] };
}

export function buildNatV6Draft(original?: StaticNatMappingV6ConfigView): StaticNatMappingV6ConfigView {
  return original ? mergePreservingUnknown(original, {})
    : { enable: false, remark: "", l4_protocols: [], port_config: { mode: "ports", ports: [] } };
}

// The V4 wire format contains individual WAN/LAN pairs, including for ranges.
export function natV4PortRange(start: number, end: number, lanStart = start) {
  if (![start, end, lanStart, lanStart + end - start].every((port) => portNumber.safeParse(port).success) || start > end) {
    throw new RangeError("Invalid NAT port range");
  }
  return Array.from({ length: end - start + 1 }, (_, offset) => ({ wan_port: start + offset, lan_port: lanStart + offset }));
}

const protocols = z.array(z.literal([6, 17]));
export function natV4ConflictParams(port: number, values: number[]) {
  return { wan_port: portNumber.parse(port), protocols: protocols.min(1).parse(values).join(",") };
}

const blacklistSchema = z.object({
  enable: z.boolean(), remark: z.string(),
  source: z.array(z.discriminatedUnion("t", [
    ipNetwork.safeExtend({ t: z.literal("config") }), geoReference.extend({ t: z.literal("geo_key") }),
  ])),
});
const common = {
  enable: z.boolean(), remark: z.string(), l4_protocols: protocols, wan_link_id: z.guid().nullish(),
};
const local = z.object({ t: z.literal("local") });
const v4Schema = z.object({
  ...common,
  lan_target: z.discriminatedUnion("t", [
    local, z.object({ t: z.literal("address"), ipv4: z.ipv4() }), z.object({ t: z.literal("device"), device_id: z.guid() }),
  ]).nullish(),
  mapping_pair_ports: z.array(z.object({ wan_port: portNumber, lan_port: portNumber })),
});
const v6Schema = z.object({
  ...common,
  lan_target: z.discriminatedUnion("t", [
    local, z.object({ t: z.literal("address"), ipv6: z.ipv6() }),
    z.object({ t: z.literal("device"), device_ids: z.array(z.guid()).optional() }),
  ]).nullish(),
  port_config: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("all") }),
    z.object({ mode: z.literal("ports"), ports: z.array(z.int().min(0).max(65535)) }),
  ]),
});

export function hasInvertedGeoSource(source: FirewallBlacklistConfig["source"]) {
  return source.some((item) => item.t === "geo_key" && item.inverse === true);
}

export const prepareBlacklist = (...edit: ConfigEdit<FirewallBlacklistConfig>) =>
  prepareConfig<FirewallBlacklistConfig>(edit, blacklistSchema, ({ source, enable }, original) => {
    const existing = (original?.source ?? []).filter((src): src is Extract<FirewallBlacklistConfig["source"][number], { t: "geo_key" }> =>
      src.t === "geo_key" && src.inverse === true);
    const issues: string[] = [];
    if (original && !original.enable && enable && hasInvertedGeoSource(source)) issues.push("enable");
    source.forEach((src, index) => {
      if (src.t !== "geo_key" || !src.inverse) return;
      const match = existing.findIndex((old) => old.name === src.name && old.key === src.key
        && (old.attribute_key ?? null) === (src.attribute_key ?? null));
      if (match < 0) issues.push(`source.${index}.inverse`);
      else existing.splice(match, 1);
    });
    return issues;
  });

const nil = "00000000-0000-0000-0000-000000000000";

export function prepareNatV4(...edit: ConfigEdit<StaticNatMappingV4ConfigView>) {
  return prepareConfig<StaticNatMappingV4ConfigView>(edit, v4Schema, ({ enable, lan_target, mapping_pair_ports }) => {
    const issues: string[] = [];
    if (enable && (!lan_target || (lan_target.t === "device" && lan_target.device_id === nil))) issues.push("lan_target");
    const wanPorts = new Set(mapping_pair_ports.map((pair) => pair.wan_port));
    if ((enable && !wanPorts.size) || wanPorts.size !== mapping_pair_ports.length) issues.push("mapping_pair_ports");
    return issues;
  });
}

export function prepareNatV6(...edit: ConfigEdit<StaticNatMappingV6ConfigView>) {
  return prepareConfig<StaticNatMappingV6ConfigView>(edit, v6Schema, ({ enable, lan_target: target, port_config: config }) => {
    if (!enable) return [];
    const issues: string[] = [];
    if (!target) issues.push("lan_target");
    if (target?.t === "device") {
      const ids = target.device_ids?.map((id) => id.toLowerCase()) ?? [];
      if (!ids.length || ids.includes(nil) || new Set(ids).size !== ids.length) issues.push("lan_target.device_ids");
    }
    if (config.mode === "ports") {
      const ports = new Set(config.ports);
      if (!ports.size || ports.has(0) || ports.size !== config.ports.length) issues.push("port_config.ports");
    } else if (target?.t === "local" || (target?.t === "address" && /^[0:.]+$/.test(target.ipv6))) {
      issues.push("local_all_ports");
    }
    return issues;
  });
}
