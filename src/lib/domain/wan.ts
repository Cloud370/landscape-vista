import { withUpdateAt, type Patch } from "./concurrency.ts";
import type {
  HealthCheckRuntime, PdRuntime, RouteStatusView,
  V4Runtime, WanLinkConfig, WanLinkSectionsSnapshot, WanLinkStatus, WanRouteEntry,
} from "@landscape-router/types/api/schemas/index.ts";
import type { WanLinkSummary } from "./overview";
import { serviceState, type interfaceReadings } from "./telemetry.ts";

export function hasWanSession({ session }: WanLinkConfig) {
  const ethernet = !session.kind || session.kind.t === "ethernet";
  return !!session.v4?.enable || (ethernet && !!session.pd?.enable);
}

function address(v4?: V4Runtime) {
  if (!v4) return null;
  if (v4.t === "static") return v4.ip;
  if ("online" in v4) return v4.online.local_ip;
  if ("bound" in v4) return v4.bound.ip;
  if ("renewing" in v4) return v4.renewing.ip;
  if ("rebinding" in v4) return v4.rebinding.ip;
  return null;
}

function prefix(pd?: PdRuntime) {
  if (!pd || typeof pd === "string") return null;
  const lease = "bound" in pd ? pd.bound : "renewing" in pd ? pd.renewing : pd.rebinding;
  return `${lease.prefix_ip}/${lease.prefix_len}`;
}

function probe(runtime?: HealthCheckRuntime, route?: WanRouteEntry) {
  const round = runtime && typeof runtime === "object" ? runtime.running : null;
  const replies = round?.probes.flatMap(({ rtt_ms }) => rtt_ms == null ? [] : [rtt_ms]) ?? [];
  // The router retains its EWMA after timeouts. Only plot rounds with fresh replies.
  const latency = replies.length ? round?.rtt_ewma_ms ?? replies.reduce((a, b) => a + b) / replies.length : null;
  return { health: round?.state ?? route?.health, latency };
}

export function prepareWanLinkUpdate(original: WanLinkConfig, patch: Patch<WanLinkConfig>) {
  // A protocol or VLAN mode switch replaces that tagged variant, including credentials.
  const retainVariant = <T extends { t: string }>(before: T | undefined, next: { t?: string } | undefined) =>
    next?.t && next.t !== before?.t ? undefined : before;
  const session = original.session;
  const base = {
    ...original,
    vlan: retainVariant(original.vlan, patch.vlan),
    session: {
      ...session,
      kind: retainVariant(session.kind, patch.session?.kind),
      v4: session.v4 ? {
        ...session.v4,
        model: retainVariant(session.v4.model, patch.session?.v4?.model),
      } : undefined,
    },
  };
  return withUpdateAt<WanLinkConfig>(base, patch);
}

function linkState(state: WanLinkStatus["state"] | undefined, probes: ReturnType<typeof probe>[]): WanLinkSummary["state"] {
  if (state === "failed" || state === "stop") return "offline";
  if (state === "degraded") return "degraded";
  if (state !== "running") return "unknown";
  if (probes.some(({ health }) => health === "unhealthy")) {
    return probes.some(({ health }) => health === "healthy") ? "degraded" : "offline";
  }
  const verified = probes.some(({ health, latency }) => health === "healthy" && latency !== null);
  return verified ? "online" : "running";
}

export interface WanReadings {
  links: WanLinkConfig[];
  statuses: Record<string, WanLinkStatus>;
  runtimes?: Record<string, WanLinkSectionsSnapshot | null>;
  routing?: RouteStatusView | null;
}

export function mapWanLinks(
  { links, statuses, runtimes, routing }: WanReadings,
  { indices, rates, hasStats }: ReturnType<typeof interfaceReadings>,
) {
  const byLink = (routes: WanRouteEntry[] = []) =>
    new Map(routes.flatMap((route) => "Link" in route.owner ? [[route.owner.Link, route] as const] : []));
  const ipv4 = byLink(routing?.ipv4_wan);
  const ipv6 = byLink(routing?.ipv6_wan);
  const entries = links.map((config) => {
    const { id, session, attach_iface_name: physicalIface } = config;
    if (!id) throw new Error("Missing WAN link ID");
    const ifaceName = session.kind?.t === "pppd" ? session.kind.ppp_iface_name : physicalIface;
    const v4 = ipv4.get(id);
    const v6 = ipv6.get(id);
    const index = v4?.info.ifindex ?? v6?.info.ifindex ?? indices.get(ifaceName);
    const status = statuses[id];
    const runtime = runtimes?.[id];
    const active = hasWanSession(config) && status?.state !== "idle";
    const probeEnabled = !!config.health_check?.enable;
    const probes = active && probeEnabled ? [
      probe(runtime?.health_check, v4), probe(runtime?.health_check_v6, v6),
    ] : [];
    const state = active ? linkState(status?.state, probes) : "unconfigured";
    const model = session.v4?.model;
    const v4Default = !!session.v4?.enable && !!model && "default_router" in model && !!model.default_router;
    const v6Default = !!session.pd?.enable && !!session.pd.default_router;
    const defaultRoute = active && (v4?.info.default_route ?? v4Default);
    const primary = defaultRoute || (active && (v6?.info.default_route ?? v6Default));
    const pd = serviceState(active && !!session.pd?.enable, status?.pd);
    const link: WanLinkSummary = {
      id, ifaceName, name: config.name?.trim() || ifaceName,
      role: primary ? "primary" : "secondary", defaultRoute, media: "ethernet",
      session: { kind: !session.kind || session.kind.t === "ethernet" ? "Ethernet" : "PPPoE", physicalIface },
      services: {
        session: serviceState(active, status?.session),
        v4: serviceState(active && !!session.v4?.enable, status?.ipv4),
        pd,
        nat: serviceState(!!config.nat?.enable, status?.nat4, status?.nat6),
        mss: serviceState(!!config.mss?.enable, status?.mss),
        mssValue: config.mss?.clamp_size ?? undefined,
        firewall: serviceState(!!config.firewall?.enable, status?.firewall),
        healthCheck: serviceState(probeEnabled, status?.health_check, status?.health_check_v6),
      },
      state, probeEnabled,
      latencyMs: state === "offline" ? null : probes.find(({ latency }) => latency !== null)?.latency ?? null,
      packetLossPct: null, lastProbeSecondsAgo: null, sparklineMs: [],
      ipv4: active ? address(runtime?.v4) ?? v4?.info.iface_ip ?? null : null,
      ipv6Prefix: pd === "disabled" ? null : prefix(runtime?.pd),
      downloadBps: null, uploadBps: null,
    };
    return { link, index, active };
  });

  const configured = entries.filter(({ active }) => active);
  if (configured.length === 1 && configured[0]) configured[0].link.role = "primary";
  // A shared carrier (e.g. native VLANs) has one counter and no per-link breakdown.
  const usage = new Map<number, number>();
  for (const { index } of configured) {
    if (index !== undefined) usage.set(index, (usage.get(index) ?? 0) + 1);
  }
  // Landscape 0.29.x eBPF iface_stats omits quiet/idle active WAN links (0 packets in window).
  // When iface_stats is available (metrics enabled & fetched), a known ifindex absent from the map reads 0 bps.
  const wanRate = (index?: number) => {
    const measured = rates(index);
    if (!hasStats || index === undefined) return measured;
    return {
      downloadBps: measured.downloadBps ?? 0,
      uploadBps: measured.uploadBps ?? 0,
    };
  };
  for (const { link, index } of configured) {
    if (index !== undefined && usage.get(index) === 1) Object.assign(link, wanRate(index));
  }
  const measured = Array.from(usage.keys(), wanRate);
  function total(key: "downloadBps" | "uploadBps") {
    if (!hasStats || !measured.length || configured.some(({ index }) => index === undefined)) return null;
    let sum = 0;
    for (const rate of measured) {
      if (rate[key] === null) return null;
      sum += rate[key];
    }
    return sum;
  }
  const wanLinks = entries.map(({ link }) => link);
  return {
    wanLinks, needsInitialSetup: !configured.length,
    totalDownloadBps: total("downloadBps"),
    totalUploadBps: total("uploadBps"),
    primaryLatencyMs: wanLinks.find(({ role }) => role === "primary")?.latencyMs ?? null,
  };
}
