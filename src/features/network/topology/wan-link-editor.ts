import { ipAddress } from "../../../lib/domain/policy.ts";
import type { CreateWanLinkPayload, InterfaceNode, WanLinkFullConfig, WanLinkVlanConfig } from "./topology-types.ts";

type Kind = NonNullable<CreateWanLinkPayload["session"]["kind"]>;
type V4 = NonNullable<CreateWanLinkPayload["session"]["v4"]>;
type V4Model = NonNullable<V4["model"]>;
type WanCarrier = Pick<InterfaceNode, "ifaceName" | "kind">;

export function createWanLinkDraft(original: WanLinkFullConfig | null, carrier: { ifaceName: string; mac: string | null } | undefined) {
  const kind = original?.session.kind;
  const v4 = original?.session.v4;
  const model = v4?.model;
  const vlan = original?.vlan;
  const probe = original?.health_check?.probe;
  return {
    name: original?.name ?? "",
    attachIface: original?.attach_iface_name ?? carrier?.ifaceName ?? "eth0",
    sessionKind: kind?.t ?? "ethernet",
    pppIfaceName: kind?.t === "pppd" ? kind.ppp_iface_name : "ppp0",
    pppUser: kind?.t === "pppd" ? kind.peer_id : kind?.t === "pppoe_native" ? kind.username ?? "" : "",
    pppPass: kind && "password" in kind ? kind.password ?? "" : "",
    pppMru: String(kind?.t === "pppoe_native" ? kind.requested_mru : 1492),
    v4Enable: v4?.enable ?? !original,
    ethernetV4Model: model?.t === "ipcp" ? "dhcp_client" as const : model?.t ?? "dhcp_client",
    v4DefaultRoute: model && "default_router" in model ? model.default_router ?? false : !original,
    staticIp: model?.t === "static" ? model.ipv4 ?? "" : "",
    staticMask: String(model?.t === "static" ? model.ipv4_mask ?? "" : 24),
    staticGw: model?.t === "static" ? model.default_router_ip ?? "" : "",
    pdEnable: original?.session.pd?.enable ?? false,
    pdMac: original?.session.pd?.mac || carrier?.mac || "02:00:5e:00:00:01",
    pdExpectedLen: String(original ? original.session.pd?.expected_pd_len ?? "" : 60),
    pdDefaultRoute: original?.session.pd?.default_router ?? !original,
    vlanMode: vlan?.t ?? "none",
    vlanVid: String(vlan?.t === "single" ? vlan.vid : 35),
    qinqSVid: String(vlan?.t === "qinq" ? vlan.s_vid : 100),
    qinqCVid: String(vlan?.t === "qinq" ? vlan.c_vid : 200),
    natEnable: original?.nat?.enable ?? !original,
    firewallEnable: original?.firewall?.enable ?? !original,
    mssEnable: original?.mss?.enable ?? false,
    mssValue: String(original?.mss?.clamp_size ?? ""),
    healthEnable: original?.health_check?.enable ?? false,
    probeGateway: probe?.probe_gateway ?? false,
  };
}

export type WanLinkDraft = ReturnType<typeof createWanLinkDraft>;

export function wanIpv4Modes(kind: Kind["t"]): V4Model["t"][] {
  return kind === "ethernet" ? ["dhcp_client", "static", "nothing"] : ["ipcp"];
}

export function wanIpv4Mode(draft: WanLinkDraft): V4Model["t"] {
  return draft.sessionKind === "ethernet" ? draft.ethernetV4Model : "ipcp";
}

export function switchWanSession(draft: WanLinkDraft, initial: WanLinkDraft, sessionKind: Kind["t"]) {
  if (sessionKind === draft.sessionKind) return draft;
  const saved = sessionKind === initial.sessionKind ? initial : createWanLinkDraft(null, undefined);
  const { pppIfaceName, pppUser, pppPass, pppMru } = saved;
  return { ...draft, sessionKind, pppIfaceName, pppUser, pppPass, pppMru };
}

export function nativeWanVlanRestriction(
  draft: Pick<WanLinkDraft, "sessionKind" | "attachIface">, carriers: readonly WanCarrier[],
) {
  const carrier = carriers.find(({ ifaceName }) => ifaceName === draft.attachIface.trim());
  if (carrier?.kind === "vlan") return "carrier";
  return draft.sessionKind === "pppd" ? "pppd" : null;
}

function rangedInteger(raw: string, min: number, max: number) {
  const value = Number(raw);
  return /^\d+$/.test(raw.trim()) && value >= min && value <= max ? value : null;
}

export function prepareWanLinkDraft(
  draft: WanLinkDraft, initial: WanLinkDraft, original: WanLinkFullConfig | null, carriers: readonly WanCarrier[] = [],
) {
  const errors: Partial<Record<keyof WanLinkDraft, string>> = {};
  const changed = (key: keyof WanLinkDraft) => draft[key] !== initial[key];
  const required = "required";
  if (!draft.attachIface.trim()) errors.attachIface = required;

  const oldKind = original?.session.kind;
  let kind: Kind;
  if (draft.sessionKind === "pppd") {
    if (!draft.pppIfaceName.trim()) errors.pppIfaceName = required;
    if (!draft.pppUser.trim()) errors.pppUser = required;
    const pppd = oldKind?.t === "pppd" ? oldKind : undefined;
    kind = {
      ...pppd, t: "pppd",
      ppp_iface_name: !pppd || changed("pppIfaceName") ? draft.pppIfaceName.trim() : pppd.ppp_iface_name,
      peer_id: !pppd || changed("pppUser") ? draft.pppUser.trim() : pppd.peer_id,
      password: draft.pppPass,
    };
  } else if (draft.sessionKind === "pppoe_native") {
    const mru = rangedInteger(draft.pppMru, 1, 65535);
    if (mru === null) errors.pppMru = "integerRange";
    const native = oldKind?.t === "pppoe_native" ? oldKind : undefined;
    kind = {
      ...native, t: "pppoe_native",
      requested_mru: mru ?? 1492,
      ...(!native || changed("pppUser") ? { username: draft.pppUser.trim() } : {}),
      ...(!native || changed("pppPass") ? { password: draft.pppPass } : {}),
    };
  } else {
    kind = oldKind?.t === "ethernet" ? oldKind : { t: "ethernet" };
  }

  const oldV4 = original?.session.v4;
  const oldModel = oldV4?.model;
  const mode = wanIpv4Mode(draft);
  const defaultRoute = !oldModel || oldModel.t !== mode || changed("v4DefaultRoute")
    ? { default_router: draft.v4DefaultRoute } : {};
  let model: V4Model;
  if (mode === "static") {
    const previous = oldModel?.t === "static" ? oldModel : undefined;
    const ip = draft.staticIp.trim();
    const gateway = draft.staticGw.trim();
    const mask = rangedInteger(draft.staticMask, 0, 32);
    if (draft.v4Enable && (!ipAddress.safeParse(ip).success || ip.includes(":"))) errors.staticIp = "ipv4Invalid";
    if (gateway && (!ipAddress.safeParse(gateway).success || gateway.includes(":"))) errors.staticGw = "ipv4Invalid";
    if (draft.staticMask.trim() && mask === null) errors.staticMask = "integerRange";
    model = {
      ...previous, t: "static", ...defaultRoute,
      ipv4: !previous || changed("staticIp") ? ip || null : previous.ipv4,
      ipv6: previous?.ipv6 ?? null,
      default_router_ip: !previous || changed("staticGw") ? gateway || null : previous.default_router_ip,
      ...(!previous || changed("staticMask") ? { ipv4_mask: mask } : {}),
    };
  } else {
    model = { ...(oldModel?.t === mode ? oldModel : {}), t: mode, ...(mode === "nothing" ? {} : defaultRoute) } as V4Model;
  }

  const oldVlan = original?.vlan;
  const vlanRestriction = nativeWanVlanRestriction(draft, carriers);
  if (vlanRestriction && draft.vlanMode !== "none") errors.vlanMode = "wanNativeVlanUnavailable";
  const vlanMode = vlanRestriction ? "none" : draft.vlanMode;
  let vlan: WanLinkVlanConfig;
  if (vlanMode === "single") {
    const vid = rangedInteger(draft.vlanVid, 1, 4094);
    if (vid === null) errors.vlanVid = "vidRange";
    vlan = { ...(oldVlan?.t === "single" ? oldVlan : {}), t: "single", vid: vid ?? 1 };
  } else if (vlanMode === "qinq") {
    const sVid = rangedInteger(draft.qinqSVid, 1, 4094);
    const cVid = rangedInteger(draft.qinqCVid, 1, 4094);
    if (sVid === null) errors.qinqSVid = "vidRange";
    if (cVid === null) errors.qinqCVid = "vidRange";
    vlan = { ...(oldVlan?.t === "qinq" ? oldVlan : {}), t: "qinq", s_vid: sVid ?? 1, c_vid: cVid ?? 1 };
  } else {
    vlan = oldVlan?.t === "none" ? oldVlan : { t: "none" };
  }

  const oldPd = original?.session.pd;
  const prefix = rangedInteger(draft.pdExpectedLen, 56, 64);
  if (draft.pdExpectedLen.trim() && prefix === null) errors.pdExpectedLen = "pdLenRange";
  if (draft.pdEnable && !/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(draft.pdMac.trim())) errors.pdMac = "macInvalid";
  const mss = rangedInteger(draft.mssValue, 536, 1500);
  if (draft.mssValue.trim() && mss === null) errors.mssValue = "integerRange";

  const probe = original?.health_check?.probe;
  if (draft.healthEnable && !(draft.probeGateway || probe?.targets?.length)) errors.healthEnable = "wanProbeRequired";

  const v4Changed = (["sessionKind", "v4Enable", "ethernetV4Model", "v4DefaultRoute", "staticIp", "staticMask", "staticGw"] as const)
    .some(changed);
  const pdChanged = (["pdEnable", "pdMac", "pdExpectedLen", "pdDefaultRoute"] as const).some(changed);
  const payload: CreateWanLinkPayload = {
    attach_iface_name: changed("attachIface") || !original ? draft.attachIface.trim() : original.attach_iface_name,
    name: changed("name") || !original ? draft.name.trim() : original.name,
    vlan: oldVlan || !original || changed("vlanMode") ? vlan : undefined,
    session: {
      ...original?.session,
      kind: oldKind || !original || changed("sessionKind") ? kind : undefined,
      v4: !original || v4Changed ? { ...oldV4, enable: draft.v4Enable, model } : oldV4,
      pd: !original || pdChanged ? {
        ...oldPd,
        ...(!original || changed("pdEnable") ? { enable: draft.pdEnable } : {}),
        mac: !oldPd || changed("pdMac") || (draft.pdEnable && !oldPd.mac)
          ? draft.pdMac.trim() : oldPd.mac,
        ...(!original || changed("pdExpectedLen") ? { expected_pd_len: prefix } : {}),
        ...(!original || changed("pdDefaultRoute") ? { default_router: draft.pdDefaultRoute } : {}),
      } : oldPd,
    },
    nat: !original || changed("natEnable") ? { ...original?.nat, enable: draft.natEnable } : original.nat,
    firewall: !original || changed("firewallEnable") ? { ...original?.firewall, enable: draft.firewallEnable } : original.firewall,
    mss: !original || changed("mssEnable") || changed("mssValue") ? {
      ...original?.mss, enable: draft.mssEnable, ...(changed("mssValue") ? { clamp_size: mss } : {}),
    } : original.mss,
    health_check: !original || changed("healthEnable") || changed("probeGateway") ? {
      ...original?.health_check, enable: draft.healthEnable,
      ...(changed("probeGateway") ? { probe: { ...probe, t: "icmp" as const, probe_gateway: draft.probeGateway } } : {}),
    } : original.health_check,
  };
  return { errors, payload };
}
