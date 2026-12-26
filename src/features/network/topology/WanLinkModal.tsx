import { useId, useState } from "react";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useTranslation } from "react-i18next";
import { SwitchRow } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { DialogClose, ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input, PasswordInput } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import type {
  CreateWanLinkPayload,
  InterfaceNode,
  WanLinkFullConfig,
} from "./topology-types";
import { topologyFormError, useWanLinkForEdit, type TopologyWriteResult } from "./useTopologyData";
import {
  createWanLinkDraft, nativeWanVlanRestriction, prepareWanLinkDraft, switchWanSession, wanIpv4Mode,
  wanIpv4Modes, type WanLinkDraft,
} from "./wan-link-editor";

const WAN_ERROR_FIELDS: Partial<Record<string, keyof WanLinkDraft>> = {
  "wan_link.empty_attach_iface": "attachIface",
  "wan_link.invalid_attach_iface": "attachIface",
  "wan_link.attach_iface_missing": "attachIface",
  "wan_link.attach_is_ppp_device": "attachIface",
  "wan_link.duplicate_ethernet_link": "attachIface",
  "wan_link.gateway_equals_address": "staticGw",
  "wan_link.lan_address_conflict": "staticIp",
  "wan_link.empty_ppp_iface": "pppIfaceName",
  "wan_link.invalid_ppp_iface": "pppIfaceName",
  "wan_link.ppp_same_as_attach": "pppIfaceName",
  "wan_link.ppp_iface_in_use": "pppIfaceName",
  "wan_link.ppp_iface_conflict": "pppIfaceName",
  "wan_link.invalid_expected_pd_len": "pdExpectedLen",
  "wan_link.invalid_mss_clamp_size": "mssValue",
  "wan_link.vlan.nested": "vlanMode",
  "wan_link.vlan.unsupported_for_pppd": "vlanMode",
};

interface WanLinkModalProps {
  open: boolean;
  editWanId: string | null;
  carrierCandidates: readonly InterfaceNode[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    original: WanLinkFullConfig | null,
    payload: CreateWanLinkPayload,
  ) => Promise<TopologyWriteResult>;
}

export function WanLinkModal(props: WanLinkModalProps) {
  const { t } = useTranslation();
  const { open, editWanId, onClose } = props;
  const editQuery = useWanLinkForEdit(open ? editWanId : null);
  if (!open) return null;
  if (editWanId && !editQuery.data) {
    return (
      <ModalDialog open onOpenChange={(next) => { if (!next) onClose(); }} size="wide"
        title={t("networkTopology.modals.wanEditTitle")} closeLabel={t("networkTopology.actions.close")}>
        {editQuery.isError ? <FormError>{t("networkTopology.modals.wanLoadError")}</FormError>
          : <p className="py-10 text-center text-xs text-muted">{t("networkTopology.modals.wanLoading")}</p>}
      </ModalDialog>
    );
  }
  return <WanLinkEditor key={editWanId ?? "create"} {...props} loaded={editWanId ? editQuery.data ?? null : null} />;
}

function WanLinkEditor({
  open, editWanId, carrierCandidates, busy, onClose, onSubmit, loaded,
}: WanLinkModalProps & { loaded: WanLinkFullConfig | null }) {
  const { t } = useTranslation();
  const [original] = useState(loaded);
  const session = useEditorSession(editWanId ?? "create");
  const isEdit = original !== null;
  const [initial] = useState(() => createWanLinkDraft(original, carrierCandidates[0]));
  const [draft, setDraft] = useState(initial);
  const [submitError, setSubmitError] = useState<string>();
  const [errors, setErrors] = useState<Partial<Record<keyof WanLinkDraft, string>>>({});
  const edit = <K extends keyof WanLinkDraft>(key: K, value: WanLinkDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };
  const {
    name, attachIface, sessionKind, pppIfaceName, pppUser, pppPass, pppMru, v4Enable,
    v4DefaultRoute, staticIp, staticMask, staticGw, pdEnable, pdMac, pdExpectedLen, pdDefaultRoute,
    vlanVid, qinqSVid, qinqCVid, natEnable, firewallEnable, mssEnable, mssValue, healthEnable,
    probeGateway,
  } = draft;
  const v4Model = wanIpv4Mode(draft);
  const vlanRestriction = nativeWanVlanRestriction(draft, carrierCandidates);
  const vlanMode = vlanRestriction ? "none" : draft.vlanMode;

  const formId = useId();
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

  const carrierOptions = carrierCandidates.map((node) => ({
    value: node.ifaceName,
    label: node.ifaceName,
    meta: node.zone ? t(`networkTopology.inspector.zones.${node.zone}`) : undefined,
  }));

  async function handleSave() {
    if (busy) return;
    setSubmitError(undefined);
    const { errors: issues, payload } = prepareWanLinkDraft({ ...draft, vlanMode }, initial, original, carrierCandidates);
    const nextErrors = Object.fromEntries(Object.entries(issues).map(([field, reason]) =>
      [field, t(`networkTopology.validation.${reason}`)]));
    setErrors(nextErrors);
    if (Object.keys(issues).length > 0) return;
    const currentSession = session.current;
    const result = await onSubmit(original, payload);
    if (session.current !== currentSession) return;
    if (result.kind === "success") {
      onClose();
      return;
    }
    const { id, args, message } = topologyFormError(t, result);
    const field = id ? WAN_ERROR_FIELDS[id] : undefined;
    if (id?.startsWith("wan_link.health_check.")) setErrors({ healthEnable: message });
    else if (id?.startsWith("wan_link.ppp_field_") || id === "wan_link.empty_ppp_field") {
      setErrors({ [args?.field === "password" ? "pppPass" : "pppUser"]: message });
    } else if (id === "wan_link.vlan.invalid_vid") {
      const vidField = vlanMode === "qinq" ? args?.field === "c_vid" ? "qinqCVid" : "qinqSVid" : "vlanVid";
      setErrors({ [vidField]: message });
    } else if (field) setErrors({ [field]: message });
    else setSubmitError(message);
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
            type="submit" form={formId}
            size="sm"
            variant="primary"
            disabled={busy}
          >
            {busy ? t("networkTopology.actions.saving") : t("networkTopology.actions.save")}
          </Button>
        </>
      }
    >
      <form id={formId} className="grid gap-4" noValidate onSubmit={(event) => {
        event.preventDefault();
        void handleSave();
      }}>
        {submitError && <FormError>{submitError}</FormError>}
        {/* Identity & Carrier */}
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <FormField htmlFor={nameId} label={t("networkTopology.modals.wanNameLabel")}>
            <Input
              id={nameId}
              value={name}
              placeholder={t("networkTopology.modals.wanNamePlaceholder")}
              onChange={(e) => edit("name", e.target.value)}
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
                id={attachId}
                variant="field" searchable
                aria-invalid={Boolean(errors.attachIface)}
                aria-describedby={errors.attachIface ? `${attachId}-error` : undefined}
                label={t("networkTopology.modals.wanAttachLabel")}
                value={attachIface}
                options={carrierOptions}
                onChange={(value) => edit("attachIface", value)}
                disabled={busy}
              />
            ) : (
              <Input
                id={attachId}
                aria-invalid={Boolean(errors.attachIface)}
                aria-describedby={errors.attachIface ? `${attachId}-error` : undefined}
                value={attachIface}
                onChange={(e) => edit("attachIface", e.target.value)}
                disabled={busy}
              />
            )}
          </FormField>
        </div>

        {/* Session Kind */}
        <div className="grid gap-2.5 border-t border-hairline pt-3">
          <div className="text-xs font-semibold text-ink">
            {t("networkTopology.modals.wanSessionKindLabel")}
          </div>
          <SegmentedControl
            variant="field"
            ariaLabel={t("networkTopology.modals.wanSessionKindLabel")}
            disabled={busy}
            value={sessionKind}
            onChange={(kind) => setDraft((prev) => switchWanSession(prev, initial, kind))}
            options={[
              { value: "ethernet", label: t("networkTopology.modals.wanKindEthernet") },
              { value: "pppd", label: t("networkTopology.modals.wanKindPppd") },
              { value: "pppoe_native", label: t("networkTopology.modals.wanKindPppoeNative") },
            ]}
          />

          {sessionKind !== "ethernet" ? (
            <div className="grid items-start gap-3 pt-1 sm:grid-cols-2">
              {sessionKind === "pppd" ? (
                <FormField
                  htmlFor={pppIfaceId}
                  label={t("networkTopology.modals.wanPppIfaceLabel")}
                  error={errors.pppIfaceName}
                >
                  <Input
                    id={pppIfaceId}
                    aria-invalid={Boolean(errors.pppIfaceName)}
                    aria-describedby={errors.pppIfaceName ? `${pppIfaceId}-error` : undefined}
                    value={pppIfaceName}
                    onChange={(e) => edit("pppIfaceName", e.target.value)}
                    disabled={busy}
                  />
                </FormField>
              ) : (
                <FormField htmlFor={pppMruId} label={t("networkTopology.modals.wanPppMruLabel")} error={errors.pppMru}>
                  <Input
                    id={pppMruId}
                    aria-invalid={Boolean(errors.pppMru)}
                    aria-describedby={errors.pppMru ? `${pppMruId}-error` : undefined}
                    type="number"
                    value={pppMru}
                    onChange={(e) => edit("pppMru", e.target.value)}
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
                  aria-invalid={Boolean(errors.pppUser)}
                  aria-describedby={errors.pppUser ? `${pppUserId}-error` : undefined}
                  value={pppUser}
                  onChange={(e) => edit("pppUser", e.target.value)}
                  disabled={busy}
                />
              </FormField>

              <div className="sm:col-span-2">
                <FormField htmlFor={pppPassId} label={t("networkTopology.modals.wanPppPassLabel")} error={errors.pppPass}>
                  <PasswordInput
                    id={pppPassId}
                    aria-invalid={Boolean(errors.pppPass)}
                    aria-describedby={errors.pppPass ? `${pppPassId}-error` : undefined}
                    value={pppPass}
                    onChange={(e) => edit("pppPass", e.target.value)}
                    disabled={busy}
                  />
                </FormField>
              </div>
            </div>
          ) : null}
        </div>

        {/* Native VLAN Tagging (Single / QinQ without inventing OS VLAN nodes) */}
        <div className="grid gap-2.5 border-t border-hairline pt-3">
          <div className="text-xs font-semibold text-ink">
            {t("networkTopology.modals.wanVlanModeLabel")}
          </div>
          <SegmentedControl
            variant="field"
            ariaLabel={t("networkTopology.modals.wanVlanModeLabel")}
            disabled={busy}
            value={vlanMode}
            onChange={(value) => { if (!vlanRestriction) edit("vlanMode", value); }}
            options={[
              { value: "none", label: t("networkTopology.modals.wanVlanNone") },
              { value: "single", label: t("networkTopology.modals.wanVlanSingle"), disabled: Boolean(vlanRestriction) },
              { value: "qinq", label: t("networkTopology.modals.wanVlanQinq"), disabled: Boolean(vlanRestriction) },
            ]}
          />
          {vlanRestriction ? (
            <p className="text-xs text-muted">
              {t(vlanRestriction === "pppd"
                ? "networkTopology.modals.wanVlanPppdHint" : "networkTopology.modals.wanVlanCarrierHint")}
            </p>
          ) : null}
          {errors.vlanMode ? <FormError>{errors.vlanMode}</FormError> : null}
          {vlanMode === "single" ? (
            <FormField
              htmlFor={vlanVidId}
              label={t("networkTopology.modals.wanVlanVid")}
              error={errors.vlanVid}
            >
              <Input
                id={vlanVidId}
                aria-invalid={Boolean(errors.vlanVid)}
                aria-describedby={errors.vlanVid ? `${vlanVidId}-error` : undefined}
                type="number"
                min={1}
                max={4094}
                value={vlanVid}
                onChange={(e) => edit("vlanVid", e.target.value)}
                disabled={busy}
              />
            </FormField>
          ) : vlanMode === "qinq" ? (
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <FormField
                htmlFor={qinqSId}
                label={t("networkTopology.modals.wanVlanSVid")}
                error={errors.qinqSVid}
              >
                <Input
                  id={qinqSId}
                  aria-invalid={Boolean(errors.qinqSVid)}
                  aria-describedby={errors.qinqSVid ? `${qinqSId}-error` : undefined}
                  type="number"
                  min={1}
                  max={4094}
                  value={qinqSVid}
                  onChange={(e) => edit("qinqSVid", e.target.value)}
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
                  aria-invalid={Boolean(errors.qinqCVid)}
                  aria-describedby={errors.qinqCVid ? `${qinqCId}-error` : undefined}
                  type="number"
                  min={1}
                  max={4094}
                  value={qinqCVid}
                  onChange={(e) => edit("qinqCVid", e.target.value)}
                  disabled={busy}
                />
              </FormField>
            </div>
          ) : null}
        </div>

        {/* IPv4 & IPv6-PD */}
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <div className="space-y-2.5 border-t border-hairline pt-3">
            <SwitchRow label={t(sessionKind === "ethernet" ? "networkTopology.modals.wanV4Enable" : "networkTopology.modals.wanPppEnable")}
              hint={sessionKind === "ethernet" ? undefined : t("networkTopology.modals.wanPppEnableHint")}
              checked={v4Enable} onChange={(value) => edit("v4Enable", value)} disabled={busy} />

            {v4Enable ? (
              <div className="space-y-2.5">
                <SegmentedControl
                  variant="field"
                  ariaLabel={t("networkTopology.modals.wanV4ModelLabel")}
                  disabled={busy}
                  value={v4Model}
                  onChange={(value) => { if (value !== "ipcp") edit("ethernetV4Model", value); }}
                  options={wanIpv4Modes(sessionKind).map((value) => ({
                    value,
                    label: t(value === "dhcp_client" ? "networkTopology.modals.wanV4Dhcp"
                      : value === "ipcp" ? "networkTopology.modals.wanV4Ipcp"
                      : value === "static" ? "networkTopology.modals.wanV4Static" : "networkTopology.modals.wanV4Nothing"),
                  }))}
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
                        aria-invalid={Boolean(errors.staticIp)}
                        aria-describedby={errors.staticIp ? `${staticIpId}-error` : undefined}
                        value={staticIp}
                        onChange={(e) => edit("staticIp", e.target.value)}
                        disabled={busy}
                      />
                    </FormField>
                    <div className="grid grid-cols-2 items-start gap-2">
                      <FormField htmlFor={staticMaskId} label={t("networkTopology.modals.wanStaticMask")} error={errors.staticMask}>
                        <Input
                          id={staticMaskId}
                          aria-invalid={Boolean(errors.staticMask)}
                          aria-describedby={errors.staticMask ? `${staticMaskId}-error` : undefined}
                          type="number"
                          min={1}
                          max={32}
                          value={staticMask}
                          onChange={(e) => edit("staticMask", e.target.value)}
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
                          aria-invalid={Boolean(errors.staticGw)}
                          aria-describedby={errors.staticGw ? `${staticGwId}-error` : undefined}
                          value={staticGw}
                          onChange={(e) => edit("staticGw", e.target.value)}
                          disabled={busy}
                        />
                      </FormField>
                    </div>
                  </div>
                ) : null}
                <SwitchRow label={t("networkTopology.modals.wanV4DefaultRoute")} guideTopic="wanHealthDefaultRoute" checked={v4DefaultRoute} onChange={(value) => edit("v4DefaultRoute", value)} disabled={busy} />
              </div>
            ) : null}
          </div>

          <div className="space-y-2.5 border-t border-hairline pt-3">
            <SwitchRow label={t("networkTopology.modals.wanPdEnable")} guideTopic="ipv6PdMatrix" checked={pdEnable} onChange={(value) => edit("pdEnable", value)} disabled={busy} />

            {pdEnable ? (
              <div className="space-y-2.5">
                <FormField
                  htmlFor={pdMacId}
                  label={t("networkTopology.modals.wanPdMac")}
                  error={errors.pdMac}
                >
                  <Input
                    id={pdMacId}
                    aria-invalid={Boolean(errors.pdMac)}
                    aria-describedby={errors.pdMac ? `${pdMacId}-error` : undefined}
                    value={pdMac}
                    onChange={(e) => edit("pdMac", e.target.value)}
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
                    aria-invalid={Boolean(errors.pdExpectedLen)}
                    aria-describedby={errors.pdExpectedLen ? `${pdLenId}-error` : undefined}
                    type="number"
                    min={56}
                    max={64}
                    value={pdExpectedLen}
                    onChange={(e) => edit("pdExpectedLen", e.target.value)}
                    disabled={busy}
                  />
                </FormField>
                <SwitchRow label={t("networkTopology.modals.wanPdDefaultRoute")} checked={pdDefaultRoute} onChange={(value) => edit("pdDefaultRoute", value)} disabled={busy} />
              </div>
            ) : null}
          </div>
        </div>

        {/* Link Services */}
        <div className="space-y-2.5 border-t border-hairline pt-3">
          <div className="text-xs font-semibold text-ink">
            {t("networkTopology.modals.wanServicesTitle")}
          </div>
          <div className="grid items-start gap-x-4 sm:grid-cols-2">
            <SwitchRow label={t("networkTopology.modals.wanNat")} checked={natEnable} onChange={(value) => edit("natEnable", value)} disabled={busy} />
            <SwitchRow label={t("networkTopology.modals.wanFirewall")} checked={firewallEnable} onChange={(value) => edit("firewallEnable", value)} disabled={busy} />
            <div>
              <SwitchRow label={t("networkTopology.modals.wanHealthCheck")} guideTopic="wanHealthDefaultRoute" checked={healthEnable}
                onChange={(value) => edit("healthEnable", value)} disabled={busy} />
              {healthEnable ? (
                <SwitchRow label={t("networkTopology.modals.wanProbeGateway")} checked={probeGateway}
                  onChange={(value) => edit("probeGateway", value)} disabled={busy} />
              ) : null}
              {errors.healthEnable ? <FormError>{errors.healthEnable}</FormError> : null}
            </div>
            <SwitchRow label={t("networkTopology.modals.wanMss")} guideTopic="wanHealthDefaultRoute" checked={mssEnable} onChange={(value) => edit("mssEnable", value)} disabled={busy} />
          </div>
          {mssEnable ? (
            <div className="max-w-48 pt-1">
              <FormField htmlFor={mssValId} label={t("networkTopology.modals.wanMssValue")} error={errors.mssValue}>
                <Input
                  id={mssValId}
                  aria-invalid={Boolean(errors.mssValue)}
                  aria-describedby={errors.mssValue ? `${mssValId}-error` : undefined}
                  type="number"
                  min={536}
                  max={1500}
                  value={mssValue}
                  onChange={(e) => edit("mssValue", e.target.value)}
                  disabled={busy}
                />
              </FormField>
            </div>
          ) : null}
        </div>
      </form>
    </ModalDialog>
  );
}
