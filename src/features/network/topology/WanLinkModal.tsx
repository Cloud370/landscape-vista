import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { DialogClose, ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input, PasswordInput } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import type {
  CreateWanLinkPayload,
  InterfaceNode,
  WanLinkFullConfig,
  WanLinkVlanConfig,
} from "./topology-types";
import { useWanLinkForEdit } from "./useTopologyData";

const MAC_RE = /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

type SessionKindTab = "ethernet" | "pppd" | "pppoe_native";
type V4ModelTab = "dhcp_client" | "ipcp" | "static" | "nothing";
type VlanModeTab = "none" | "single" | "qinq";

interface WanLinkModalProps {
  open: boolean;
  editWanId: string | null;
  carrierCandidates: readonly InterfaceNode[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    original: WanLinkFullConfig | null,
    payload: CreateWanLinkPayload,
  ) => Promise<boolean>;
}

export function WanLinkModal({
  open,
  editWanId,
  carrierCandidates,
  busy,
  onClose,
  onSubmit,
}: WanLinkModalProps) {
  const { t } = useTranslation();
  const isEdit = Boolean(editWanId);
  const editQuery = useWanLinkForEdit(open ? editWanId : null);
  const loaded = isEdit ? editQuery.data ?? null : null;

  const [name, setName] = useState("");
  const [attachIface, setAttachIface] = useState("");
  const [sessionKind, setSessionKind] = useState<SessionKindTab>("ethernet");
  const [pppIfaceName, setPppIfaceName] = useState("ppp0");
  const [pppUser, setPppUser] = useState("");
  const [pppPass, setPppPass] = useState("");
  const [pppMru, setPppMru] = useState("1492");

  const [v4Enable, setV4Enable] = useState(true);
  const [v4Model, setV4Model] = useState<V4ModelTab>("dhcp_client");
  const [v4DefaultRoute, setV4DefaultRoute] = useState(true);
  const [staticIp, setStaticIp] = useState("");
  const [staticMask, setStaticMask] = useState("24");
  const [staticGw, setStaticGw] = useState("");

  const [pdEnable, setPdEnable] = useState(false);
  const [pdMac, setPdMac] = useState("02:00:5e:00:00:01");
  const [pdExpectedLen, setPdExpectedLen] = useState("60");
  const [pdDefaultRoute, setPdDefaultRoute] = useState(true);

  const [vlanMode, setVlanMode] = useState<VlanModeTab>("none");
  const [vlanVid, setVlanVid] = useState("35");
  const [qinqSVid, setQinqSVid] = useState("100");
  const [qinqCVid, setQinqCVid] = useState("200");

  const [natEnable, setNatEnable] = useState(true);
  const [firewallEnable, setFirewallEnable] = useState(true);
  const [mssEnable, setMssEnable] = useState(true);
  const [mssValue, setMssValue] = useState("1452");
  const [healthEnable, setHealthEnable] = useState(true);

  const [errors, setErrors] = useState<Record<string, string>>({});

  const nameId = useId();
  const attachId = useId();
  const pppIfaceId = useId();
  const pppUserId = useId();
  const pppPassId = useId();
  const pppMruId = useId();
  const staticIpId = useId();
  const staticMaskId = useId();
  const staticGwId = useId();
  const pdMacId = useId();
  const pdLenId = useId();
  const vlanVidId = useId();
  const qinqSId = useId();
  const qinqCId = useId();
  const mssValId = useId();

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (isEdit) {
      if (!loaded) return;
      setName(loaded.name ?? "");
      setAttachIface(loaded.attach_iface_name);
      const kind = loaded.session.kind;
      if (kind?.t === "pppd") {
        setSessionKind("pppd");
        setPppIfaceName(kind.ppp_iface_name);
        setPppUser(kind.peer_id);
        setPppPass(kind.password);
      } else if (kind?.t === "pppoe_native") {
        setSessionKind("pppoe_native");
        setPppUser(kind.username ?? "");
        setPppPass(kind.password ?? "");
        setPppMru(String(kind.requested_mru ?? 1492));
      } else {
        setSessionKind("ethernet");
      }

      setV4Enable(Boolean(loaded.session.v4?.enable));
      const model = loaded.session.v4?.model;
      if (model?.t === "static") {
        setV4Model("static");
        setV4DefaultRoute(Boolean(model.default_router));
        setStaticIp(model.ipv4 ?? "");
        setStaticMask(String(model.ipv4_mask ?? 24));
        setStaticGw(model.default_router_ip ?? "");
      } else if (model?.t === "ipcp") {
        setV4Model("ipcp");
        setV4DefaultRoute(Boolean(model.default_router));
      } else if (model?.t === "nothing") {
        setV4Model("nothing");
      } else {
        setV4Model("dhcp_client");
        setV4DefaultRoute(Boolean(model && "default_router" in model && model.default_router));
      }

      setPdEnable(Boolean(loaded.session.pd?.enable));
      setPdMac(loaded.session.pd?.mac || "02:00:5e:00:00:01");
      setPdExpectedLen(String(loaded.session.pd?.expected_pd_len ?? 60));
      setPdDefaultRoute(Boolean(loaded.session.pd?.default_router ?? true));

      if (loaded.vlan?.t === "single") {
        setVlanMode("single");
        setVlanVid(String(loaded.vlan.vid));
      } else if (loaded.vlan?.t === "qinq") {
        setVlanMode("qinq");
        setQinqSVid(String(loaded.vlan.s_vid));
        setQinqCVid(String(loaded.vlan.c_vid));
      } else {
        setVlanMode("none");
      }

      setNatEnable(loaded.nat?.enable ?? true);
      setFirewallEnable(loaded.firewall?.enable ?? true);
      setMssEnable(Boolean(loaded.mss?.enable));
      setMssValue(String(loaded.mss?.clamp_size ?? 1452));
      setHealthEnable(Boolean(loaded.health_check?.enable));
      return;
    }

    const defaultCarrier = carrierCandidates[0];
    setName("");
    setAttachIface(defaultCarrier?.ifaceName ?? "eth0");
    setSessionKind("ethernet");
    setPppIfaceName("ppp0");
    setPppUser("");
    setPppPass("");
    setPppMru("1492");
    setV4Enable(true);
    setV4Model("dhcp_client");
    setV4DefaultRoute(true);
    setStaticIp("");
    setStaticMask("24");
    setStaticGw("");
    setPdEnable(false);
    setPdMac(defaultCarrier?.mac || "02:00:5e:00:00:01");
    setPdExpectedLen("60");
    setPdDefaultRoute(true);
    setVlanMode("none");
    setVlanVid("35");
    setQinqSVid("100");
    setQinqCVid("200");
    setNatEnable(true);
    setFirewallEnable(true);
    setMssEnable(false);
    setMssValue("1452");
    setHealthEnable(true);
  }, [open, isEdit, loaded, carrierCandidates]);

  const carrierOptions = carrierCandidates.map((node) => ({
    value: node.ifaceName,
    label: node.ifaceName,
    meta: node.zone ?? undefined,
  }));

  async function handleSave() {
    if (isEdit && !loaded) return;
    const nextErrors: Record<string, string> = {};

    if (!attachIface.trim()) nextErrors.attachIface = t("networkTopology.validation.required");
    if (sessionKind === "pppd") {
      if (!pppIfaceName.trim()) nextErrors.pppIfaceName = t("networkTopology.validation.required");
      if (!pppUser.trim()) nextErrors.pppUser = t("networkTopology.validation.required");
    }
    if (v4Enable && v4Model === "static") {
      if (!IPV4_RE.test(staticIp.trim())) nextErrors.staticIp = t("networkTopology.validation.ipv4Invalid");
      if (staticGw.trim() && !IPV4_RE.test(staticGw.trim())) {
        nextErrors.staticGw = t("networkTopology.validation.ipv4Invalid");
      }
    }
    if (pdEnable) {
      if (!MAC_RE.test(pdMac.trim())) nextErrors.pdMac = t("networkTopology.validation.macInvalid");
      const pdLenNum = Number.parseInt(pdExpectedLen.trim(), 10);
      if (!Number.isInteger(pdLenNum) || pdLenNum < 48 || pdLenNum > 64) {
        nextErrors.pdExpectedLen = t("networkTopology.validation.pdLenRange");
      }
    }

    let vlan: WanLinkVlanConfig = { t: "none" };
    if (vlanMode === "single") {
      const vidNum = Number.parseInt(vlanVid.trim(), 10);
      if (!Number.isInteger(vidNum) || vidNum < 1 || vidNum > 4094) {
        nextErrors.vlanVid = t("networkTopology.validation.vidRange");
      } else {
        vlan = { t: "single", vid: vidNum, pcp: 0 };
      }
    } else if (vlanMode === "qinq") {
      const sNum = Number.parseInt(qinqSVid.trim(), 10);
      const cNum = Number.parseInt(qinqCVid.trim(), 10);
      if (!Number.isInteger(sNum) || sNum < 1 || sNum > 4094) {
        nextErrors.qinqSVid = t("networkTopology.validation.vidRange");
      }
      if (!Number.isInteger(cNum) || cNum < 1 || cNum > 4094) {
        nextErrors.qinqCVid = t("networkTopology.validation.vidRange");
      }
      if (!nextErrors.qinqSVid && !nextErrors.qinqCVid) {
        vlan = { t: "qinq", s_vid: sNum, c_vid: cNum };
      }
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const kindPayload: CreateWanLinkPayload["session"]["kind"] =
      sessionKind === "pppd"
        ? {
            t: "pppd",
            ppp_iface_name: pppIfaceName.trim(),
            peer_id: pppUser.trim(),
            password: pppPass,
          }
        : sessionKind === "pppoe_native"
          ? {
              t: "pppoe_native",
              username: pppUser.trim() || undefined,
              password: pppPass || undefined,
              requested_mru: Number.parseInt(pppMru, 10) || 1492,
            }
          : { t: "ethernet" };

    const v4ModelPayload: NonNullable<CreateWanLinkPayload["session"]["v4"]>["model"] =
      v4Model === "static"
        ? {
            t: "static",
            ipv4: staticIp.trim(),
            ipv4_mask: Number.parseInt(staticMask, 10) || 24,
            default_router_ip: staticGw.trim() || null,
            ipv6: null,
            default_router: v4DefaultRoute,
          }
        : v4Model === "ipcp"
          ? { t: "ipcp", default_router: v4DefaultRoute }
          : v4Model === "nothing"
            ? { t: "nothing" }
            : { t: "dhcp_client", default_router: v4DefaultRoute };

    const payload: CreateWanLinkPayload = {
      name: name.trim() || undefined,
      attach_iface_name: attachIface.trim(),
      vlan,
      session: {
        kind: kindPayload,
        v4: { enable: v4Enable, model: v4ModelPayload },
        pd: {
          enable: pdEnable,
          mac: pdMac.trim(),
          expected_pd_len: Number.parseInt(pdExpectedLen, 10) || 60,
          default_router: pdDefaultRoute,
        },
      },
      nat: { enable: natEnable },
      firewall: { enable: firewallEnable },
      mss: { enable: mssEnable, clamp_size: Number.parseInt(mssValue, 10) || 1452 },
      health_check: { enable: healthEnable },
    };

    const ok = await onSubmit(loaded, payload);
    if (ok) onClose();
  }

  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      size="wide"
      title={t(
        isEdit ? "networkTopology.modals.wanEditTitle" : "networkTopology.modals.wanCreateTitle",
      )}
      description={t("networkTopology.modals.wanDesc")}
      closeLabel={t("networkTopology.actions.close")}
      footer={
        <>
          <DialogClose asChild>
            <Button type="button" size="sm" disabled={busy}>
              {t("forms.cancel")}
            </Button>
          </DialogClose>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={busy || (isEdit && (editQuery.isLoading || editQuery.isError))}
            onClick={() => void handleSave()}
          >
            {busy ? t("networkTopology.actions.saving") : t("networkTopology.actions.save")}
          </Button>
        </>
      }
    >
      {isEdit && editQuery.isLoading ? (
        <p className="py-10 text-center text-xs text-muted">
          {t("networkTopology.modals.wanLoading")}
        </p>
      ) : isEdit && editQuery.isError ? (
        <FormError>{t("networkTopology.modals.wanLoadError")}</FormError>
      ) : (
        <div className="grid gap-4">
          {/* Identity & Carrier */}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField htmlFor={nameId} label={t("networkTopology.modals.wanNameLabel")}>
              <Input
                id={nameId}
                value={name}
                placeholder={t("networkTopology.modals.wanNamePlaceholder")}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
              />
            </FormField>

            <FormField
              htmlFor={attachId}
              label={t("networkTopology.modals.wanAttachLabel")}
              error={errors.attachIface}
            >
              {carrierOptions.length > 0 ? (
                <SelectMenu
                  label={t("networkTopology.modals.wanAttachLabel")}
                  value={attachIface}
                  options={carrierOptions}
                  onChange={setAttachIface}
                  disabled={busy}
                />
              ) : (
                <Input
                  id={attachId}
                  value={attachIface}
                  onChange={(e) => setAttachIface(e.target.value)}
                  disabled={busy}
                />
              )}
            </FormField>
          </div>

          {/* Session Kind */}
          <div className="grid gap-2.5 rounded-control border border-hairline bg-surface-subtle/40 p-3.5">
            <div className="text-xs font-semibold text-ink">
              {t("networkTopology.modals.wanSessionKindLabel")}
            </div>
            <SegmentedControl
              ariaLabel={t("networkTopology.modals.wanSessionKindLabel")}
              size="xs"
              disabled={busy}
              value={sessionKind}
              onChange={(next) => {
                setSessionKind(next);
                if (next !== "ethernet" && v4Model === "dhcp_client") setV4Model("ipcp");
              }}
              options={[
                { value: "ethernet", label: t("networkTopology.modals.wanKindEthernet") },
                { value: "pppd", label: t("networkTopology.modals.wanKindPppd") },
                { value: "pppoe_native", label: t("networkTopology.modals.wanKindPppoeNative") },
              ]}
            />

            {sessionKind !== "ethernet" ? (
              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                {sessionKind === "pppd" ? (
                  <FormField
                    htmlFor={pppIfaceId}
                    label={t("networkTopology.modals.wanPppIfaceLabel")}
                    error={errors.pppIfaceName}
                  >
                    <Input
                      id={pppIfaceId}
                      value={pppIfaceName}
                      onChange={(e) => setPppIfaceName(e.target.value)}
                      disabled={busy}
                    />
                  </FormField>
                ) : (
                  <FormField htmlFor={pppMruId} label={t("networkTopology.modals.wanPppMruLabel")}>
                    <Input
                      id={pppMruId}
                      type="number"
                      value={pppMru}
                      onChange={(e) => setPppMru(e.target.value)}
                      disabled={busy}
                    />
                  </FormField>
                )}

                <FormField
                  htmlFor={pppUserId}
                  label={t("networkTopology.modals.wanPppUserLabel")}
                  error={errors.pppUser}
                >
                  <Input
                    id={pppUserId}
                    value={pppUser}
                    onChange={(e) => setPppUser(e.target.value)}
                    disabled={busy}
                  />
                </FormField>

                <div className="sm:col-span-2">
                  <FormField htmlFor={pppPassId} label={t("networkTopology.modals.wanPppPassLabel")}>
                    <PasswordInput
                      id={pppPassId}
                      value={pppPass}
                      onChange={(e) => setPppPass(e.target.value)}
                      disabled={busy}
                    />
                  </FormField>
                </div>
              </div>
            ) : null}
          </div>

          {/* Native VLAN Tagging (Single / QinQ without inventing OS VLAN nodes) */}
          <div className="grid gap-2.5 rounded-control border border-hairline bg-surface-subtle/40 p-3.5">
            <div className="text-xs font-semibold text-ink">
              {t("networkTopology.modals.wanVlanModeLabel")}
            </div>
            <SegmentedControl
              ariaLabel={t("networkTopology.modals.wanVlanModeLabel")}
              size="xs"
              disabled={busy}
              value={vlanMode}
              onChange={setVlanMode}
              options={[
                { value: "none", label: t("networkTopology.modals.wanVlanNone") },
                { value: "single", label: t("networkTopology.modals.wanVlanSingle") },
                { value: "qinq", label: t("networkTopology.modals.wanVlanQinq") },
              ]}
            />
            {vlanMode === "single" ? (
              <FormField
                htmlFor={vlanVidId}
                label={t("networkTopology.modals.wanVlanVid")}
                error={errors.vlanVid}
              >
                <Input
                  id={vlanVidId}
                  type="number"
                  min={1}
                  max={4094}
                  value={vlanVid}
                  onChange={(e) => setVlanVid(e.target.value)}
                  disabled={busy}
                />
              </FormField>
            ) : vlanMode === "qinq" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField
                  htmlFor={qinqSId}
                  label={t("networkTopology.modals.wanVlanSVid")}
                  error={errors.qinqSVid}
                >
                  <Input
                    id={qinqSId}
                    type="number"
                    min={1}
                    max={4094}
                    value={qinqSVid}
                    onChange={(e) => setQinqSVid(e.target.value)}
                    disabled={busy}
                  />
                </FormField>
                <FormField
                  htmlFor={qinqCId}
                  label={t("networkTopology.modals.wanVlanCVid")}
                  error={errors.qinqCVid}
                >
                  <Input
                    id={qinqCId}
                    type="number"
                    min={1}
                    max={4094}
                    value={qinqCVid}
                    onChange={(e) => setQinqCVid(e.target.value)}
                    disabled={busy}
                  />
                </FormField>
              </div>
            ) : null}
          </div>

          {/* IPv4 & IPv6-PD */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2.5 rounded-control border border-hairline bg-surface-subtle/40 p-3.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={v4Enable}
                  onChange={(e) => setV4Enable(e.target.checked)}
                  disabled={busy}
                  className="size-4 accent-accent"
                />
                <span>{t("networkTopology.modals.wanV4Enable")}</span>
              </label>

              {v4Enable ? (
                <div className="space-y-2.5">
                  <SegmentedControl
                    ariaLabel={t("networkTopology.modals.wanV4ModelLabel")}
                    size="xs"
                    disabled={busy}
                    value={v4Model}
                    onChange={setV4Model}
                    options={[
                      { value: "dhcp_client", label: t("networkTopology.modals.wanV4Dhcp") },
                      { value: "ipcp", label: t("networkTopology.modals.wanV4Ipcp") },
                      { value: "static", label: t("networkTopology.modals.wanV4Static") },
                      { value: "nothing", label: t("networkTopology.modals.wanV4Nothing") },
                    ]}
                  />
                  {v4Model === "static" ? (
                    <div className="grid gap-2">
                      <FormField
                        htmlFor={staticIpId}
                        label={t("networkTopology.modals.wanStaticIp")}
                        error={errors.staticIp}
                      >
                        <Input
                          id={staticIpId}
                          value={staticIp}
                          onChange={(e) => setStaticIp(e.target.value)}
                          disabled={busy}
                        />
                      </FormField>
                      <div className="grid grid-cols-2 gap-2">
                        <FormField htmlFor={staticMaskId} label={t("networkTopology.modals.wanStaticMask")}>
                          <Input
                            id={staticMaskId}
                            type="number"
                            min={1}
                            max={32}
                            value={staticMask}
                            onChange={(e) => setStaticMask(e.target.value)}
                            disabled={busy}
                          />
                        </FormField>
                        <FormField
                          htmlFor={staticGwId}
                          label={t("networkTopology.modals.wanStaticGw")}
                          error={errors.staticGw}
                        >
                          <Input
                            id={staticGwId}
                            value={staticGw}
                            onChange={(e) => setStaticGw(e.target.value)}
                            disabled={busy}
                          />
                        </FormField>
                      </div>
                    </div>
                  ) : null}
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={v4DefaultRoute}
                      onChange={(e) => setV4DefaultRoute(e.target.checked)}
                      disabled={busy}
                      className="size-3.5 accent-accent"
                    />
                    <span>{t("networkTopology.modals.wanV4DefaultRoute")}</span>
                  </label>
                </div>
              ) : null}
            </div>

            <div className="space-y-2.5 rounded-control border border-hairline bg-surface-subtle/40 p-3.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={pdEnable}
                  onChange={(e) => setPdEnable(e.target.checked)}
                  disabled={busy}
                  className="size-4 accent-accent"
                />
                <span>{t("networkTopology.modals.wanPdEnable")}</span>
              </label>

              {pdEnable ? (
                <div className="space-y-2.5">
                  <FormField
                    htmlFor={pdMacId}
                    label={t("networkTopology.modals.wanPdMac")}
                    error={errors.pdMac}
                  >
                    <Input
                      id={pdMacId}
                      value={pdMac}
                      onChange={(e) => setPdMac(e.target.value)}
                      disabled={busy}
                    />
                  </FormField>
                  <FormField
                    htmlFor={pdLenId}
                    label={t("networkTopology.modals.wanPdExpectedLen")}
                    error={errors.pdExpectedLen}
                  >
                    <Input
                      id={pdLenId}
                      type="number"
                      min={48}
                      max={64}
                      value={pdExpectedLen}
                      onChange={(e) => setPdExpectedLen(e.target.value)}
                      disabled={busy}
                    />
                  </FormField>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={pdDefaultRoute}
                      onChange={(e) => setPdDefaultRoute(e.target.checked)}
                      disabled={busy}
                      className="size-3.5 accent-accent"
                    />
                    <span>{t("networkTopology.modals.wanPdDefaultRoute")}</span>
                  </label>
                </div>
              ) : null}
            </div>
          </div>

          {/* Link Services */}
          <div className="space-y-2.5 rounded-control border border-hairline bg-surface-subtle/40 p-3.5">
            <div className="text-xs font-semibold text-ink">
              {t("networkTopology.modals.wanServicesTitle")}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={natEnable}
                  onChange={(e) => setNatEnable(e.target.checked)}
                  disabled={busy}
                  className="size-4 accent-accent"
                />
                <span>{t("networkTopology.modals.wanNat")}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={firewallEnable}
                  onChange={(e) => setFirewallEnable(e.target.checked)}
                  disabled={busy}
                  className="size-4 accent-accent"
                />
                <span>{t("networkTopology.modals.wanFirewall")}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={healthEnable}
                  onChange={(e) => setHealthEnable(e.target.checked)}
                  disabled={busy}
                  className="size-4 accent-accent"
                />
                <span>{t("networkTopology.modals.wanHealthCheck")}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={mssEnable}
                  onChange={(e) => setMssEnable(e.target.checked)}
                  disabled={busy}
                  className="size-4 accent-accent"
                />
                <span>{t("networkTopology.modals.wanMss")}</span>
              </label>
            </div>
            {mssEnable ? (
              <div className="max-w-48 pt-1">
                <FormField htmlFor={mssValId} label={t("networkTopology.modals.wanMssValue")}>
                  <Input
                    id={mssValId}
                    type="number"
                    min={536}
                    max={1492}
                    value={mssValue}
                    onChange={(e) => setMssValue(e.target.value)}
                    disabled={busy}
                  />
                </FormField>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
