import type { IfacesInfo, LanSwitchStatus, NetworkIfaceConfig, SysIface } from "@landscape-router/types/api/schemas/index.ts";
import type { InterfaceNode } from "./topology-graph.ts";

export function interfaceSegment(name: string) {
  if (!name || name === "." || name === "..") throw new TypeError("Invalid interface name");
  return encodeURIComponent(name);
}

function interfaceState(status?: SysIface): InterfaceNode["state"] {
  if (!status || status.dev_status.t === "notpresent") return "missing";
  if (!status.carrier || status.dev_status.t === "down" || status.dev_status.t === "lowerlayerdown") return "down";
  return status.dev_status.t === "up" ? "up" : "unknown";
}

export function interfaceNodes(ifaces: IfacesInfo, switchStatus: LanSwitchStatus | null | undefined, indices: Map<string, number>) {
  const names = new Map(Array.from(indices, ([name, index]) => [index, name]));
  const ports = new Map<string, InterfaceNode>();
  const switched = new Map(switchStatus?.ifaces.map((port) => [port.iface_name, port]));
  const missing = new Set(switchStatus?.missing_ifaces);
  function add(name: string, config?: NetworkIfaceConfig, status?: SysIface, hint?: "bridge" | "nic") {
    const create = config?.create_dev_type;
    const kind = status?.dev_kind === "bridge" || status?.dev_kind === "vlan" ? status.dev_kind
      : create?.t === "bridge" || create?.t === "vlan" ? create.t : hint ?? "nic";
    const sw = switched.get(name);
    const parent = (status?.peer_link_id && names.get(status.peer_link_id)) || null;
    const port: InterfaceNode = {
      id: `iface:${name}`, kind, name, ifaceName: name, isCallerPath: false,
      managed: config ? true : status ? false : null,
      zone: config?.zone_type ?? null, boot: config?.enable_in_boot ?? null,
      index: status?.index ?? sw?.ifindex ?? null, mac: status?.mac ?? null, carrier: status?.carrier ?? null,
      state: missing.has(name) ? "missing" : !status && sw ? sw.up ? "up" : "down" : interfaceState(status),
      controller: (status?.controller_id && names.get(status.controller_id)) || config?.controller_name || null,
      parent: kind === "vlan" ? parent ?? (create?.t === "vlan" ? create.parent_iface_name : null) : null,
      vlanId: status?.vlan_id ?? (create?.t === "vlan" ? create.vlan_id : null),
    };
    ports.set(name, port);
    return port;
  }
  for (const { config, status } of ifaces.managed) add(config.name, config, status);
  for (const { status } of ifaces.unmanaged) {
    // SysIface::can_be_managed excludes transient PPP, veth and tunnel interfaces.
    if (status.dev_kind === "bridge" || status.dev_kind === "vlan" ||
      (status.dev_kind === "unknow" && status.dev_type === "ethernet")) add(status.iface_name, undefined, status);
  }
  const ensure = (name: string, kind?: "bridge" | "nic") => ports.get(name) ?? add(name, undefined, undefined, kind);
  return { ports, ensure };
}
