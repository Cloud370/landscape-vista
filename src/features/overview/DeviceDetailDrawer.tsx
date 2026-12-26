import { Compass } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { KeyValueRow } from "@/components/ui/key-value-row";
import type { TopDeviceSummary } from "@/lib/domain/overview";
import { formatBitRateInline } from "@/lib/utils";
import { overviewDevicePath } from "./device-link";
import { formatFlowLabel } from "./useOverviewMotion";

export function DeviceDetailDrawer({ device, capture, onClose, onTrace, backLabel }: {
  device: TopDeviceSummary;
  capture: boolean;
  onClose: () => void;
  onTrace?: () => void;
  backLabel?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const activeShares = device.routeShares?.filter((s) => s.downloadBps + s.uploadBps > 0);
  const multiShares = activeShares && activeShares.length > 1 ? activeShares : null;
  const primaryShare = activeShares?.[0] ?? device.routeShares?.[0];
  const primaryFlowName = primaryShare
    ? formatFlowLabel(t, primaryShare)
    : device.routeLabel
      ? formatFlowLabel(t, { routeLabel: device.routeLabel })
      : t("overview.deviceDrawer.notRecorded");

  return (
    <ResponsiveDrawer
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={device.name}
      subtitle={device.ip ?? device.ifaceName ?? undefined}
      closeLabel={t("overview.deviceDrawer.close")}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => onClose()}>
            {backLabel ?? t("overview.deviceDrawer.close")}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate(overviewDevicePath(device))}
          >
            {t("overview.deviceDrawer.openInDevices")}
          </Button>
        </div>
      }
    >
      <div className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5 [overflow-wrap:anywhere]">
            <DeviceArtwork kind={device.kind} className="h-5 w-5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-ink">{device.name}</p>
              <Badge variant="neutral">{primaryFlowName}</Badge>
            </div>
          </div>
          {!capture && onTrace ? (
            <Button variant="secondary" size="xs" onClick={onTrace}>
              <Compass className="h-3.5 w-3.5 text-ink" />
              {t("overview.deviceDrawer.traceRoute")}
            </Button>
          ) : null}
        </div>

        <dl className="divide-y divide-hairline text-xs">
          <KeyValueRow label={t("overview.deviceDrawer.liveSpeed")}>
            ↓ {formatBitRateInline(device.downloadBps)} · ↑{" "}
            {formatBitRateInline(device.uploadBps)}
          </KeyValueRow>
          <KeyValueRow label={t("overview.deviceDrawer.activeRoute")}>
            {primaryFlowName}
          </KeyValueRow>
          <KeyValueRow label={t("overview.deviceDrawer.connection")} mono>
            {device.ifaceName ?? t("overview.lan.unknown")}
          </KeyValueRow>
          <KeyValueRow label={t("overview.deviceDrawer.ipAddress")} mono>
            {device.ip ?? t(capture ? "overview.capture.hidden" : "overview.deviceDrawer.notRecorded")}
          </KeyValueRow>
          <KeyValueRow label={t("overview.deviceDrawer.ipv6Address")} mono>
            {device.ipv6 ?? t(capture ? "overview.capture.hidden" : "overview.deviceDrawer.notRecorded")}
          </KeyValueRow>
          <KeyValueRow label={t("overview.deviceDrawer.macAddress")} mono>
            {device.mac ?? t(capture ? "overview.capture.hidden" : "overview.deviceDrawer.notRecorded")}
          </KeyValueRow>
        </dl>

        {multiShares ? (
          <div className="space-y-2 border-t border-hairline pt-3">
            <h3 className="text-xs font-semibold text-ink">{t("overview.routeDist.title")}</h3>
            <dl className="divide-y divide-hairline text-xs">
              {multiShares.map((share) => (
                <KeyValueRow
                  key={share.isUnattributed ? "unattributed" : (share.flowId !== undefined ? `flow:${share.flowId}` : share.routeLabel)}
                  label={formatFlowLabel(t, share)}
                >
                  ↓ {formatBitRateInline(share.downloadBps)} · ↑ {formatBitRateInline(share.uploadBps)}
                </KeyValueRow>
              ))}
            </dl>
          </div>
        ) : null}
      </div>
    </ResponsiveDrawer>
  );
}
