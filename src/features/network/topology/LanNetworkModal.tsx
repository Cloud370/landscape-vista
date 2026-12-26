import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { SwitchRow } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { DialogClose, ModalDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type {
  CreateLanNetworkPayload,
  LanNetworkConfig,
  LanNetworkMode,
} from "./topology-types";

import { topologyFormError, type TopologyWriteResult } from "./useTopologyData";

const MAC_RE = /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/;

interface LanNetworkModalProps {
  open: boolean;
  original: LanNetworkConfig | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    original: LanNetworkConfig | null,
    payload: CreateLanNetworkPayload,
  ) => Promise<TopologyWriteResult>;
}

export function LanNetworkModal({
  open,
  original,
  busy,
  onClose,
  onSubmit,
}: LanNetworkModalProps) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [modeKind, setModeKind] = useState<"interface" | "vlan_filtering">("interface");
  const [ifaceName, setIfaceName] = useState("br1");
  const [createBridge, setCreateBridge] = useState(true);
  const [vid, setVid] = useState("20");
  const [pcp, setPcp] = useState("0");
  const [enableRouting, setEnableRouting] = useState(true);
  const [mac, setMac] = useState("");
  const [errors, setErrors] = useState<{
    ifaceName?: string;
    vid?: string;
    pcp?: string;
    mac?: string;
  }>({});

  const [submitError, setSubmitError] = useState<string>();
  const formId = useId();
  const nameId = useId();
  const ifaceId = useId();
  const bridgeId = useId();
  const vidId = useId();
  const pcpId = useId();
  const routingId = useId();
  const macId = useId();

  useEffect(() => {
    if (!open) return;
    if (original) {
      setName(original.name ?? "");
      setModeKind(original.mode.t);
      if (original.mode.t === "interface") {
        setIfaceName(original.mode.iface_name);
        setCreateBridge(Boolean(original.mode.create_bridge));
      } else {
        setVid(String(original.mode.vid));
        setPcp(String(original.mode.pcp ?? 0));
      }
      setEnableRouting(original.enable_routing ?? true);
      setMac(original.mac ?? "");
    } else {
      setName("");
      setModeKind("interface");
      setIfaceName("br1");
      setCreateBridge(true);
      setVid("20");
      setPcp("0");
      setEnableRouting(true);
      setMac("");
    }
    setErrors({});
    setSubmitError(undefined);
  }, [open, original]);

  async function handleSave() {
    if (busy) return;
    setSubmitError(undefined);
    const nextErrors: typeof errors = {};
    let mode: LanNetworkMode;

    if (modeKind === "interface") {
      if (!ifaceName.trim()) nextErrors.ifaceName = t("networkTopology.validation.required");
      mode = {
        t: "interface",
        iface_name: ifaceName.trim(),
        create_bridge: createBridge,
      };
    } else {
      const parsedVid = vid.trim() ? Number(vid) : NaN;
      const parsedPcp = pcp.trim() ? Number(pcp) : NaN;
      if (!Number.isInteger(parsedVid) || parsedVid < 1 || parsedVid > 4094) {
        nextErrors.vid = t("networkTopology.validation.vidRange");
      }
      if (!Number.isInteger(parsedPcp) || parsedPcp < 0 || parsedPcp > 7) {
        nextErrors.pcp = t("networkTopology.validation.pcpRange");
      }
      mode = {
        t: "vlan_filtering",
        vid: parsedVid,
        pcp: parsedPcp,
      };
    }

    if (mac.trim() && !MAC_RE.test(mac.trim())) {
      nextErrors.mac = t("networkTopology.validation.macInvalid");
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const trimmedName = name.trim();
    const payload: CreateLanNetworkPayload = {
      name: original ? trimmedName : trimmedName || undefined,
      mode,
      enable_routing: enableRouting,
      mac: mac.trim() || null,
    };

    const result = await onSubmit(original, payload);
    if (result.kind === "success") {
      onClose();
      return;
    }
    const failure = topologyFormError(t, result);
    switch (failure.id) {
      case "lan_network.invalid_vid":
      case "lan_network.vid_in_use":
        setErrors({ vid: failure.message });
        break;
      case "lan_network.invalid_pcp":
        setErrors({ pcp: failure.message });
        break;
      case "lan_network.invalid_mac":
        setErrors({ mac: failure.message });
        break;
      case "lan_network.invalid_iface_name":
      case "lan_network.unsupported_interface":
      case "iface.bridge_already_exists":
      case "iface.invalid_bridge_name":
        setErrors({ ifaceName: failure.message });
        break;
      default:
        setSubmitError(failure.message);
    }
  }

  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      size="wide"
      title={t(
        original ? "networkTopology.modals.lanEditTitle" : "networkTopology.modals.lanCreateTitle",
      )}
      description={t("networkTopology.modals.lanDesc")}
      closeLabel={t("networkTopology.actions.close")}
      footer={
        <>
          <DialogClose asChild>
            <Button type="button" size="sm" disabled={busy}>
              {t("forms.cancel")}
            </Button>
          </DialogClose>
          <Button type="submit" form={formId} size="sm" variant="primary" disabled={busy}>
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
        <FormField htmlFor={nameId} label={t("networkTopology.modals.lanNameLabel")}>
          <Input
            id={nameId}
            value={name}
            placeholder={t("networkTopology.modals.lanNamePlaceholder")}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
        </FormField>

        <div className="grid gap-1.5">
          <span className="flex items-center gap-1 text-[13px] font-medium text-ink">
            <span>{t("networkTopology.modals.lanModeLabel")}</span>
            <GuideHoverCard topic="bridgeAndVlan" facts={[]} triggerSlot="field-hint" />
          </span>
          <SegmentedControl
            variant="field"
            ariaLabel={t("networkTopology.modals.lanModeLabel")}
            size="sm"
            disabled={busy || Boolean(original)}
            value={modeKind}
            onChange={setModeKind}
            options={[
              { value: "interface", label: t("networkTopology.modals.lanModeInterface") },
              { value: "vlan_filtering", label: t("networkTopology.modals.lanModeVlanFiltering") },
            ]}
          />
        </div>

        {modeKind === "interface" ? (
          <div className="grid items-start gap-3 border-t border-hairline pt-3">
            <FormField
              htmlFor={ifaceId}
              label={t("networkTopology.modals.lanIfaceLabel")}
              error={errors.ifaceName}
            >
              <Input
                id={ifaceId}
                value={ifaceName}
                placeholder={t("networkTopology.modals.lanIfacePlaceholder")}
                onChange={(e) => setIfaceName(e.target.value)}
                disabled={busy}
                aria-invalid={Boolean(errors.ifaceName)}
                aria-describedby={errors.ifaceName ? `${ifaceId}-error` : undefined}
              />
            </FormField>

            <SwitchRow id={bridgeId} label={t("networkTopology.modals.lanCreateBridge")} checked={createBridge} onChange={setCreateBridge} disabled={busy} />
          </div>
        ) : (
          <div className="grid items-start gap-3 border-t border-hairline pt-3 sm:grid-cols-2">
            <FormField
              htmlFor={vidId}
              label={t("networkTopology.modals.lanVidLabel")}
              error={errors.vid}
            >
              <Input
                id={vidId}
                type="number"
                min={1}
                max={4094}
                value={vid}
                onChange={(e) => setVid(e.target.value)}
                disabled={busy}
                aria-invalid={Boolean(errors.vid)}
                aria-describedby={errors.vid ? `${vidId}-error` : undefined}
              />
            </FormField>
            <FormField
              htmlFor={pcpId}
              label={t("networkTopology.modals.lanPcpLabel")}
              error={errors.pcp}
            >
              <Input
                id={pcpId}
                type="number"
                min={0}
                max={7}
                value={pcp}
                onChange={(e) => setPcp(e.target.value)}
                disabled={busy}
                aria-invalid={Boolean(errors.pcp)}
                aria-describedby={errors.pcp ? `${pcpId}-error` : undefined}
              />
            </FormField>
          </div>
        )}

        <SwitchRow id={routingId} label={t("networkTopology.modals.lanRoutingLabel")} guideTopic="lanDhcpIpv6Service" checked={enableRouting} onChange={setEnableRouting} disabled={busy} />

        <FormField
          htmlFor={macId}
          label={t("networkTopology.modals.lanMacLabel")}
          error={errors.mac}
        >
          <Input
            id={macId}
            value={mac}
            placeholder={t("networkTopology.modals.lanMacPlaceholder")}
            onChange={(e) => setMac(e.target.value)}
            disabled={busy}
            aria-invalid={Boolean(errors.mac)}
            aria-describedby={errors.mac ? `${macId}-error` : undefined}
          />
        </FormField>
      </form>
    </ModalDialog>
  );
}
