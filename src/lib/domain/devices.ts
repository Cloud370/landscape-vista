import type {
  CustomDhcpOption, DeviceIconPreset, DeviceTag, EnrolledDevice, EnrolledDeviceIcon,
  IpRealtimeStat, LanDeviceIpv4Source, LanDeviceIpv6Source, LanDeviceView, LanNetworkConfig,
  LandscapeMetricConfig, ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import { z } from "zod";
import { mergePreservingUnknown, withUpdateAt } from "./concurrency.ts";
import { lanIfaceName } from "./lan.ts";
import { hasMetricReadings, onlineAddressOwners } from "./telemetry.ts";

export type {
  CustomDhcpOption,
  DeviceIconPreset,
  DeviceTag,
  EnrolledDevice,
  EnrolledDeviceIcon,
  LanDeviceIpv4Source,
  LanDeviceIpv6Source,
  LanNetworkConfig,
};

interface InventoryReadings {
  discovered: LanDeviceView[];
  enrolled: EnrolledDevice[];
  tags: DeviceTag[] | null;
  networks: LanNetworkConfig[] | null;
  stats: IpRealtimeStat[] | null;
  metricStatus?: ServiceStatus | null;
  metricConfig?: LandscapeMetricConfig | null;
}

export interface DeviceRecord {
  id: string;
  name: string;
  mac: string | null;
  hostname: string | null;
  ipv4: string | null;
  ipv6: string[];
  ifaceName: string | null;
  lanNetworkId: string | null;
  lanName: string | null;
  tags: DeviceTag[];
  online: boolean;
  bound: boolean;
  lastActive: number | null;
  downloadBps: number | null;
  uploadBps: number | null;
  activeConnections: number | null;
  observation: LanDeviceView | null;
  binding: EnrolledDevice | null;
}

function normalizeMac(mac: string) {
  return mac.trim().toLowerCase().replaceAll("-", ":");
}

function deviceTraffic({ discovered, stats, metricStatus, metricConfig }: InventoryReadings) {
  const observed = stats?.some(({ stats: s }) => s.active_conns > 0 || s.ingress_bps > 0 || s.egress_bps > 0);
  if (!stats || !hasMetricReadings(metricStatus, metricConfig?.connect?.enabled, !!observed)) return null;
  const owners = onlineAddressOwners(discovered);
  const totals = new Map<LanDeviceView, { download: number; upload: number; connections: number }>();
  for (const { ip, stats: counters } of stats) {
    const device = owners.get(ip);
    if (!device) continue;
    const sum = totals.get(device) ?? { download: 0, upload: 0, connections: 0 };
    sum.download += counters.ingress_bps;
    sum.upload += counters.egress_bps;
    sum.connections += counters.active_conns;
    totals.set(device, sum);
  }
  return totals;
}

export function buildDeviceInventory(input: InventoryReadings) {
  const { discovered, enrolled, tags, networks } = input;
  const byId = new Map(enrolled.map((device) => [device.id, device]));
  const byMac = new Map<string, EnrolledDevice | null>();
  for (const device of enrolled) {
    const mac = normalizeMac(device.mac);
    byMac.set(mac, byMac.has(mac) ? null : device);
  }
  const networkById = new Map(networks?.map((network) => [network.id, network]));
  const networkByIface = new Map(networks?.map((network) => [lanIfaceName(network), network]));
  const tagById = new Map(tags?.map((tag) => [tag.id, tag]));
  const traffic = deviceTraffic(input);
  const remaining = new Set(enrolled);
  const devices: DeviceRecord[] = [];

  function add(observation: LanDeviceView | null, binding: EnrolledDevice | null) {
    const deviceId = binding?.id ?? observation?.device_id;
    const mac = binding?.mac || observation?.mac;
    const id = deviceId ? `device:${deviceId}` : observation ? `entry:${observation.entry_id}` : `mac:${mac}`;
    const ipv4 = observation?.ipv4?.ip ?? binding?.ipv4 ?? null;
    // A stored IPv6 suffix is not necessarily a currently assigned IPv6 address.
    const ipv6 = observation?.ipv6_addrs.map(({ ip }) => ip) ?? [];
    const hostname = binding?.hostname || observation?.hostname || null;
    const network = binding?.lan_network_id ? networkById.get(binding.lan_network_id)
      : networkByIface.get(observation?.iface_name ?? "");
    const ifaceName = observation?.iface_name || (network && lanIfaceName(network)) || null;
    const rates = observation && traffic?.get(observation);
    devices.push({
      id, name: binding?.name.trim() || observation?.display_name?.trim() || hostname || ipv4 || ipv6[0] || mac || id,
      mac: mac ? normalizeMac(mac) : null, hostname, ipv4, ipv6, ifaceName,
      lanNetworkId: binding?.lan_network_id ?? network?.id ?? null,
      lanName: network ? network.name?.trim() || lanIfaceName(network) : null,
      tags: binding?.tag_ids.flatMap((id) => tagById.get(id) ?? []) ?? [],
      online: observation?.online ?? false, bound: !!binding || !!deviceId,
      lastActive: observation?.last_active || null,
      downloadBps: rates?.download ?? null, uploadBps: rates?.upload ?? null,
      activeConnections: rates?.connections ?? null, observation, binding,
    });
  }

  // Preserve an explicit UUID even if the independent registry read is slightly newer.
  const linked = new Set(discovered.map((entry) => entry.device_id).filter(Boolean));
  for (const entry of discovered) {
    const match = entry.device_id ? byId.get(entry.device_id) : entry.mac ? byMac.get(normalizeMac(entry.mac)) : null;
    const binding = match && (entry.device_id || !linked.has(match.id)) && remaining.delete(match) ? match : null;
    add(entry, binding);
  }
  for (const binding of remaining) add(null, binding);
  devices.sort((a, b) => a.id.localeCompare(b.id));
  return { devices, tags, networks, trafficAvailable: traffic !== null };
}

interface DeviceFilter {
  keyword?: string;
  status?: "all" | "online" | "offline" | "bound" | "unbound";
  lanNetworkId?: string;
  tagId?: string;
}

export function filterDevices(devices: DeviceRecord[], filter: DeviceFilter) {
  const query = filter.keyword?.trim().toLowerCase();
  return devices.filter((d) => {
    if (filter.status === "online" && !d.online || filter.status === "offline" && d.online) return false;
    if (filter.status === "bound" && !d.bound || filter.status === "unbound" && d.bound) return false;
    if (filter.lanNetworkId && filter.lanNetworkId !== d.lanNetworkId) return false;
    if (filter.tagId && !d.binding?.tag_ids.includes(filter.tagId)) return false;
    return !query || [
      d.name, d.mac, d.ipv4, ...d.ipv6, d.hostname, d.ifaceName, d.lanName, d.binding?.remark,
      d.binding?.ipv4, d.binding?.ipv6, ...d.tags.map((tag) => tag.name),
    ].some((field) => field?.toLowerCase().includes(query));
  });
}

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function sortDevices(devices: DeviceRecord[], by: "traffic" | "name" | "ip" | "last-active") {
  const traffic = (d: DeviceRecord) => d.downloadBps === null ? -1 : d.downloadBps + (d.uploadBps ?? 0);
  const ip = (d: DeviceRecord) => d.ipv4 ? "4:" + d.ipv4 : d.ipv6[0] ? "6:" + d.ipv6[0] : "9:";
  return [...devices].sort((a, b) => {
    const order = by === "traffic" ? traffic(b) - traffic(a)
      : by === "last-active" ? (b.lastActive ?? -1) - (a.lastActive ?? -1)
      : by === "ip" ? natural.compare(ip(a), ip(b)) : natural.compare(a.name, b.name);
    return order || a.id.localeCompare(b.id);
  });
}

export function buildBindingDraft(device?: DeviceRecord): EnrolledDevice {
  if (device?.binding) return mergePreservingUnknown(device.binding, {});
  return {
    name: device?.name ?? "", mac: device?.mac ?? "", tag_ids: [],
    lan_network_id: device?.lanNetworkId ?? undefined, ipv4: device?.ipv4 ?? undefined,
  };
}

const macFormat = z.mac();
const networkId = z.guid();
const ipv4Format = z.ipv4();
const ipv6Format = z.ipv6();

export function prepareDeviceBinding(original: EnrolledDevice | null, draft: Partial<EnrolledDevice>) {
  const issues: ("name" | "mac" | "lan_network_id" | "ipv4" | "ipv6" | "version")[] = [];
  if (original && (!original.id || !Number.isFinite(original.update_at))) return { issues: ["version"] as const };
  const device = original ? withUpdateAt<EnrolledDevice>(original, draft)
    : mergePreservingUnknown<EnrolledDevice>(buildBindingDraft(), draft);
  if (original) device.id = original.id;
  else {
    delete device.id;
    delete device.update_at;
  }
  device.name = device.name.trim();
  device.mac = normalizeMac(device.mac);
  if (!device.name) issues.push("name");
  if (!macFormat.safeParse(device.mac).success) issues.push("mac");
  // Both new and existing registrations may omit lan_network_id when unassigned.
  if (device.lan_network_id === "") delete device.lan_network_id;
  if (device.lan_network_id != null && !networkId.safeParse(device.lan_network_id).success) issues.push("lan_network_id");
  if (typeof device.hostname === "string") {
    device.hostname = device.hostname.trim();
    if (!device.hostname) delete device.hostname;
  }
  if (device.ipv4 === "") delete device.ipv4;
  if (device.ipv6 === "") delete device.ipv6;
  if (device.ipv4 && (!ipv4Format.safeParse(device.ipv4).success || device.ipv4 === "0.0.0.0")) issues.push("ipv4");
  if (device.ipv6 && !ipv6Format.safeParse(device.ipv6).success) issues.push("ipv6");
  return issues.length ? { issues } : { device };
}
