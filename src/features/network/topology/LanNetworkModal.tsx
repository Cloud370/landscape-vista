import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { DialogClose, ModalDialog } from "@/components/ui/dialog";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type {
  CreateLanNetworkPayload,
  LanNetworkConfig,
  LanNetworkMode,
} from "./topology-types";

const MAC_RE = /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/;

interface LanNetworkModalProps {
  open: boolean;
  original: LanNetworkConfig | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    original: LanNetworkConfig | null,
    payload: CreateLanNetworkPayload,
  ) => Promise<boolean>;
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
  }, [open, original]);

  async function handleSave() {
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
      const parsedVid = Number.parseInt(vid.trim(), 10);
      const parsedPcp = Number.parseInt(pcp.trim(), 10);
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

    const payload: CreateLanNetworkPayload = {
      name: name.trim() || undefined,
      mode,
      enable_routing: enableRouting,
      mac: mac.trim() || null,
    };

    const ok = await onSubmit(original, payload);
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
          <Button type="button" size="sm" variant="primary" disabled={busy} onClick={() => void handleSave()}>
            {busy ? t("networkTopology.actions.saving") : t("networkTopology.actions.save")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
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
          <span className="text-[13px] font-medium text-ink">
            {t("networkTopology.modals.lanModeLabel")}
          </span>
          <SegmentedControl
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
          <div className="grid gap-3 rounded-control border border-hairline bg-surface-subtle/45 p-3.5">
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

            <label htmlFor={bridgeId} className="flex cursor-pointer items-center gap-2 text-xs text-ink">
              <input
                id={bridgeId}
                type="checkbox"
                checked={createBridge}
                onChange={(e) => setCreateBridge(e.target.checked)}
                disabled={busy}
                className="size-4 accent-accent"
              />
              <span>{t("networkTopology.modals.lanCreateBridge")}</span>
            </label>
          </div>
        ) : (
          <div className="grid gap-3 rounded-control border border-hairline bg-surface-subtle/45 p-3.5 sm:grid-cols-2">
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

        <label htmlFor={routingId} className="flex cursor-pointer items-center gap-2 text-xs text-ink">
          <input
            id={routingId}
            type="checkbox"
            checked={enableRouting}
            onChange={(e) => setEnableRouting(e.target.checked)}
            disabled={busy}
            className="size-4 accent-accent"
          />
          <span>{t("networkTopology.modals.lanRoutingLabel")}</span>
        </label>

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
      </div>
    </ModalDialog>
  );
}
