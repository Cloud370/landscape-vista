import type { TFunction } from "i18next";
import { Badge } from "@/components/ui/badge";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import type { DataTableColumn } from "@/components/ui/data-view/table";
import { MetricValue } from "@/components/ui/metric-value";
import { formatCompactBitRate } from "@/lib/utils";
import { formatDurationText, formatProtoLabel } from "./ConnectionDetailModal";
import { formatEndpoint, type LiveConnectionRow } from "./model";

export function buildLiveConnectionColumns(
  t: TFunction,
  onFilterFlow: (flowId: number) => void,
): DataTableColumn<LiveConnectionRow>[] {
  return [
    {
      id: "source",
      label: t("connections.live.colSource"),
      sortKey: "src",
      priority: 0,
      renderCell: (row) => {
        const ep = formatEndpoint(row.srcIp, row.srcPort, row.l4Proto);
        return (
          <div className="min-w-0 max-w-[16rem]">
            <CopyChip
              value={ep}
              display={ep}
              size="sm"
              copyLabel={t("collection.copyValue", { value: ep })}
              copiedLabel={t("collection.copied")}
            />
            {row.srcDeviceName ? (
              <p className="truncate pl-1 text-[0.6875rem] text-hint">{row.srcDeviceName}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "destination",
      label: t("connections.live.colDestination"),
      sortKey: "dst",
      priority: 0,
      renderCell: (row) => {
        const ep = formatEndpoint(row.dstIp, row.dstPort, row.l4Proto);
        return (
          <div className="min-w-0 max-w-[16rem]">
            <CopyChip
              value={ep}
              display={ep}
              size="sm"
              copyLabel={t("collection.copyValue", { value: ep })}
              copiedLabel={t("collection.copied")}
            />
          </div>
        );
      },
    },
    {
      id: "proto",
      label: t("connections.live.colProto"),
      sortKey: "proto",
      priority: 1,
      renderCell: (row) => (
        <div className="inline-flex items-center gap-1.5">
          <Badge variant={row.l4Proto === 6 ? "accent" : "neutral"} size="sm">
            {formatProtoLabel(t, row.l4Proto)}
          </Badge>
          {row.status !== "active" ? (
            <Badge variant="neutral" size="sm">
              {t(`connections.status.${row.status}`)}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: "flow",
      label: t("connections.live.colFlow"),
      priority: 1,
      renderCell: (row) => (
        <FlowChip
          label={row.flowLabel}
          color={row.flowColor}
          muted={row.flowId === 0}
          onClick={() => onFilterFlow(row.flowId)}
        />
      ),
    },
    {
      id: "iface",
      label: t("connections.live.colIface"),
      priority: 3,
      renderCell: (row) => <span className="font-mono text-xs text-muted">{row.ifaceName}</span>,
    },
    {
      id: "download",
      label: t("connections.live.colDownload"),
      align: "right",
      sortKey: "ingress",
      priority: 0,
      renderCell: (row) => {
        const dl = formatCompactBitRate(row.ingressBps);
        return (
          <MetricValue
            value={dl.value}
            unit={dl.unit}
            tone={row.ingressBps > 0 ? "ink" : "hint"}
            weight={row.ingressBps > 0 ? "semibold" : "medium"}
          />
        );
      },
    },
    {
      id: "upload",
      label: t("connections.live.colUpload"),
      align: "right",
      sortKey: "egress",
      priority: 2,
      renderCell: (row) => {
        const ul = formatCompactBitRate(row.egressBps);
        return <MetricValue value={ul.value} unit={ul.unit} tone={row.egressBps > 0 ? "muted" : "hint"} />;
      },
    },
    {
      id: "duration",
      label: t("connections.live.colDuration"),
      align: "right",
      sortKey: "duration",
      priority: 2,
      renderCell: (row) => (
        <span className="text-xs whitespace-nowrap text-muted">{formatDurationText(t, row.durationMs)}</span>
      ),
    },
  ];
}

export function LiveConnectionMobileRow({
  row,
  t,
  onSelect,
}: {
  row: LiveConnectionRow;
  t: TFunction;
  onSelect: (row: LiveConnectionRow) => void;
}) {
  const srcEp = formatEndpoint(row.srcIp, row.srcPort, row.l4Proto);
  const dstEp = formatEndpoint(row.dstIp, row.dstPort, row.l4Proto);
  return (
    <button
      type="button"
      onClick={() => onSelect(row)}
      className="flex w-full cursor-pointer flex-col gap-1.5 text-left"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
          <Badge variant={row.l4Proto === 6 ? "accent" : "neutral"} size="sm">
            {formatProtoLabel(t, row.l4Proto)}
          </Badge>
          <TruncateMiddle value={srcEp} maxLen={22} mono tone="ink" />
        </span>
        <span className="shrink-0 text-[0.6875rem] text-hint">
          {formatDurationText(t, row.durationMs)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <TruncateMiddle value={dstEp} maxLen={24} mono tone="muted" />
        <RateStack
          download={row.ingressBps}
          upload={row.egressBps}
          unitMode="bps"
          silent={row.ingressBps === 0 && row.egressBps === 0}
          silentLabel={t("insights.traffic.table.silentRate")}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-hint">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: row.flowColor }}
          />
          <span className="truncate">{row.flowLabel}</span>
          {row.srcDeviceName ? <span className="truncate">· {row.srcDeviceName}</span> : null}
        </span>
        <span className="shrink-0 font-mono">{row.ifaceName}</span>
      </div>
    </button>
  );
}
