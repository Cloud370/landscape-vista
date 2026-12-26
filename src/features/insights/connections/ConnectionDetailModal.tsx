import { ArrowUpRight, Filter, PanelRight } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { ModalDialog } from "@/components/ui/dialog";
import { KeyValueRow } from "@/components/ui/key-value-row";
import type { TopDeviceSummary } from "@/lib/domain/overview";
import { formatNumber } from "@/lib/utils";
import { decomposeDuration, formatEndpoint, type ConnectionDetailItem } from "./model";

interface ConnectionDetailModalProps {
  item: ConnectionDetailItem | null;
  sourceDevice?: TopDeviceSummary;
  destinationDevice?: TopDeviceSummary;
  onInspectDevice: (device: TopDeviceSummary) => void;
  endedFromLive?: boolean;
  onClose: () => void;
  onFilterBySource: (srcIp: string) => void;
  onInspectDeviceTraffic: (srcIp: string) => void;
}

export function formatProtoLabel(t: ReturnType<typeof useTranslation>["t"], proto: number): string {
  switch (proto) {
    case 6: return t("connections.proto.tcp");
    case 17: return t("connections.proto.udp");
    case 1: return t("connections.proto.icmp");
    case 58: return t("connections.proto.icmpv6");
    default: return t("connections.proto.other", { num: proto });
  }
}

export function formatDurationText(t: ReturnType<typeof useTranslation>["t"], durationMs: number): string {
  const parts = decomposeDuration(durationMs);
  switch (parts.kind) {
    case "subSecond": return t("connections.duration.subSecond");
    case "seconds": return t("connections.duration.seconds", { s: parts.s });
    case "minutes": return t("connections.duration.minutes", { m: parts.m, s: parts.s });
    case "hours": return t("connections.duration.hours", { h: parts.h, m: parts.m });
    case "days": return t("connections.duration.days", { d: parts.d, h: parts.h });
  }
}

function formatTimestamp(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "--";
  const date = new Date(ms);
  return `${date.toLocaleDateString(locale)} ${date.toLocaleTimeString(locale, { hour12: false })}`;
}

function EndpointValues({ ip, port, protocol }: { ip: string; port: number; protocol: number }) {
  const { t } = useTranslation();
  return (
    <>
      <CopyChip value={ip} size="sm" copyLabel={t("collection.copyValue", { value: ip })} copiedLabel={t("collection.copied")} />
      {protocol !== 1 && protocol !== 58 && port > 0 && (
        <CopyChip value={String(port)} size="sm" copyLabel={t("collection.copyValue", { value: port })} copiedLabel={t("collection.copied")} />
      )}
    </>
  );
}

export function ConnectionDetailModal({
  item,
  sourceDevice,
  destinationDevice,
  onInspectDevice,
  endedFromLive = false,
  onClose,
  onFilterBySource,
  onInspectDeviceTraffic,
}: ConnectionDetailModalProps) {
  const { t, i18n } = useTranslation();

  if (!item) return null;

  const srcEndpoint = formatEndpoint(item.srcIp, item.srcPort, item.l4Proto);
  const dstEndpoint = formatEndpoint(item.dstIp, item.dstPort, item.l4Proto);
  const l3Label = item.l3Proto === 1 ? t("connections.proto.ipv6") : t("connections.proto.ipv4");
  const l4Label = formatProtoLabel(t, item.l4Proto);
  const gressLabel = t(`connections.gress.${item.gressKey}`);
  const isLiveActive = item.status === "active" && !endedFromLive;
  const statusVariant = isLiveActive ? "healthy" : "neutral";
  const statusLabel = endedFromLive ? t("connections.detail.endedInLive") : t(`connections.status.${item.status}`);

  return (
    <ModalDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      size="wide"
      closeLabel={t("connections.detail.close")}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{t(item.kind === "live" ? "connections.detail.titleLive" : "connections.detail.titleHistory")}</span>
          <Badge variant={statusVariant} dot={isLiveActive}>
            {statusLabel}
          </Badge>
          <Badge variant="neutral">{l4Label}</Badge>
        </span>
      }
      description={
        <span className="font-mono text-xs text-muted [overflow-wrap:anywhere]">
          {`${srcEndpoint} → ${dstEndpoint}`}
        </span>
      }
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              onClose();
              onFilterBySource(item.srcIp);
            }}
          >
            <Filter className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            {t("connections.detail.filterBySrc")}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              onClose();
              onInspectDeviceTraffic(item.srcIp);
            }}
          >
            <span>{t("connections.detail.openDeviceTraffic")}</span>
            <ArrowUpRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          </Button>
        </>
      }
    >
      {endedFromLive ? (
        <p
          data-slot="connection-ended-note"
          role="status"
          className="mb-3 rounded-control bg-surface-subtle px-3 py-2 text-xs text-muted"
        >
          {t("connections.detail.lastObservedNote")}
        </p>
      ) : null}
      <dl className="divide-y divide-hairline text-sm">
        <KeyValueRow label={t("connections.detail.source")} variant="status">
          {sourceDevice ? (
            <Button variant="link" size="xs" aria-haspopup="dialog" data-action="inspect-source-device"
              onClick={() => onInspectDevice(sourceDevice)}>
              {item.srcDeviceName ?? t("connections.detail.deviceLink")}
              <PanelRight className="size-3" aria-hidden="true" />
            </Button>
          ) : item.srcDeviceName}
          <EndpointValues ip={item.srcIp} port={item.srcPort} protocol={item.l4Proto} />
        </KeyValueRow>

        <KeyValueRow label={t("connections.detail.destination")} variant="status">
          {destinationDevice && (
            <Button variant="link" size="xs" aria-haspopup="dialog" onClick={() => onInspectDevice(destinationDevice)}>
              {t("connections.detail.deviceLink")}
              <PanelRight className="size-3" aria-hidden="true" />
            </Button>
          )}
          <EndpointValues ip={item.dstIp} port={item.dstPort} protocol={item.l4Proto} />
        </KeyValueRow>

        <KeyValueRow label={t("connections.detail.protocol")}>
          {l3Label} · {l4Label} · {gressLabel}
        </KeyValueRow>

        <KeyValueRow label={t("connections.detail.flow")} variant="status">
          <FlowChip label={item.flowLabel} color={item.flowColor} />
          <span className="font-mono text-hint">{`#${item.flowId}`}</span>
          <Button asChild variant="link" size="xs">
            <Link to="/network/flows">
              {t("insights.traffic.table.openFlows")}
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
        </KeyValueRow>

        {item.flowExits.length > 0 ? (
          <KeyValueRow label={t("connections.detail.exits")} mono>
            {item.flowExits.join(" · ")}
          </KeyValueRow>
        ) : null}

        <KeyValueRow label={t("connections.detail.iface")} mono>
          {item.ifaceName} · {t("connections.iface.indexTag", { index: item.ifindex })}
        </KeyValueRow>

        {item.kind === "live" ? (
          <>
            <KeyValueRow label={t("connections.detail.liveRate")} variant="status">
              <RateStack
                download={item.ingressBps}
                upload={item.egressBps}
                unitMode="bps"
                silent={item.ingressBps === 0 && item.egressBps === 0}
                silentLabel={t("insights.traffic.table.silentRate")}
              />
            </KeyValueRow>
            <KeyValueRow label={t("connections.detail.livePps")}>
              ↓ {t("connections.ip.ppsUnit", { count: formatNumber(item.ingressPps) })} · ↑{" "}
              {t("connections.ip.ppsUnit", { count: formatNumber(item.egressPps) })}
            </KeyValueRow>
          </>
        ) : (
          <>
            <KeyValueRow label={t("connections.detail.totalBytes")} variant="status">
              <RateStack download={item.ingressBytes} upload={item.egressBytes} unitMode="bytes" />
            </KeyValueRow>
            <KeyValueRow label={t("connections.detail.totalPkts")}>
              ↓ {t("connections.ip.pktsUnit", { count: formatNumber(item.ingressPkts) })} · ↑{" "}
              {t("connections.ip.pktsUnit", { count: formatNumber(item.egressPkts) })}
            </KeyValueRow>
          </>
        )}

        <KeyValueRow label={t("connections.detail.duration")}>
          {formatDurationText(t, item.durationMs)}
        </KeyValueRow>

        <KeyValueRow label={t("connections.detail.createdAt")} mono>
          {formatTimestamp(item.createTimeMs, i18n.language)}
        </KeyValueRow>

        <KeyValueRow label={t("connections.detail.lastReport")} mono>
          {formatTimestamp(item.lastReportTime, i18n.language)}
        </KeyValueRow>

        {item.traceId > 0 ? (
          <KeyValueRow label={t("connections.detail.traceId")} mono>
            {`#${item.traceId}`}
          </KeyValueRow>
        ) : null}
      </dl>
    </ModalDialog>
  );
}
