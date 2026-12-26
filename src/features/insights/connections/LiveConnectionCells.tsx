import type { TFunction } from "i18next";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import type { DataTableColumn } from "@/components/ui/data-view/table";
import { MetricValue } from "@/components/ui/metric-value";
import { cn, formatCompactBitRate, formatNumber } from "@/lib/utils";
import { formatDurationText, formatProtoLabel } from "./ConnectionDetailModal";
import { formatEndpoint, type LiveConnectionRow } from "./model";

function computeRateBarPct(bps: number, maxRateBps: number): number {
  if (bps <= 0 || maxRateBps <= 0) return 0;
  return Math.max(4, Math.min(100, Math.round((bps / maxRateBps) * 100)));
}

export function buildLiveConnectionColumns(
  t: TFunction,
  options: {
    maxRateBps: number;
    highlightedRowIds: ReadonlySet<string> | null;
    onFilterFlow: (flowId: number) => void;
  },
): DataTableColumn<LiveConnectionRow>[] {
  const { maxRateBps, highlightedRowIds, onFilterFlow } = options;

  return [
    {
      id: "path",
      label: t("connections.live.colPath"),
      sortKey: "src",
      priority: 0,
      renderCell: (row) => {
        const srcEp = formatEndpoint(row.srcIp, row.srcPort, row.l4Proto);
        const dstEp = formatEndpoint(row.dstIp, row.dstPort, row.l4Proto);
        const protoLabel = formatProtoLabel(t, row.l4Proto);
        const isHighlighted = Boolean(highlightedRowIds?.has(row.id));

        return (
          <div className="min-w-0">
            {isHighlighted ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-1 left-0 w-[3px] rounded-r-full bg-accent"
              />
            ) : null}
            <div className={cn("flex min-w-0 items-center gap-1.5", isHighlighted && "text-accent")}>
              {/* Source identity + endpoint */}
              <div className="flex min-w-0 max-w-[16rem] items-center gap-1">
                {row.srcDeviceName ? (
                  <span className="hidden max-w-[7.5rem] shrink-0 truncate text-xs font-medium text-ink @min-[72rem]/dataview:inline">
                    {row.srcDeviceName}
                  </span>
                ) : null}
                <CopyChip
                  value={srcEp}
                  display={srcEp}
                  size="sm"
                  copyLabel={t("collection.copyValue", { value: srcEp })}
                  copiedLabel={t("collection.copied")}
                />
              </div>

              {/* Flow-tinted directional protocol connector */}
              <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden="true">
                <span
                  className="h-px w-2.5 sm:w-3.5"
                  style={{ backgroundColor: row.flowColor, opacity: row.flowId === 0 ? 0.35 : 0.65 }}
                />
                <span
                  className={cn(
                    "rounded-badge border px-1 py-px font-mono text-[0.625rem] leading-tight font-medium",
                    row.l4Proto === 6
                      ? "border-accent/25 bg-accent-soft text-accent"
                      : row.l4Proto === 17
                        ? "border-upload/25 bg-surface-subtle text-upload"
                        : "border-hairline bg-surface-subtle text-muted",
                  )}
                >
                  {protoLabel}
                </span>
                <span
                  className="h-px w-2 sm:w-3"
                  style={{ backgroundColor: row.flowColor, opacity: row.flowId === 0 ? 0.35 : 0.65 }}
                />
                <ArrowRight
                  className="-ml-0.5 size-3 shrink-0"
                  strokeWidth={2}
                  style={{ color: row.flowColor, opacity: row.flowId === 0 ? 0.6 : 0.9 }}
                />
              </span>

              {/* Destination endpoint */}
              <div className="flex min-w-0 max-w-[14rem] items-center gap-1">
                <CopyChip
                  value={dstEp}
                  display={dstEp}
                  size="sm"
                  copyLabel={t("collection.copyValue", { value: dstEp })}
                  copiedLabel={t("collection.copied")}
                />
              </div>

              {row.status !== "active" ? (
                <Badge variant="neutral" size="sm">
                  {t(`connections.status.${row.status}`)}
                </Badge>
              ) : null}
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[0.6875rem] text-muted @min-[72rem]/dataview:hidden">
              {row.srcDeviceName ? <span className="truncate font-medium text-ink">{row.srcDeviceName}</span> : null}
              <span className="truncate @min-[60rem]/dataview:hidden">{row.flowLabel} · {row.ifaceName}</span>
            </div>
          </div>
        );
      },
    },
    {
      id: "route",
      label: t("connections.live.colRouteIface"),
      priority: 2,
      widthClass: "w-36 @min-[72rem]/dataview:w-44",
      renderCell: (row) => (
        <div className="flex min-w-0 items-center gap-1.5">
          <FlowChip
            label={row.flowLabel}
            color={row.flowColor}
            muted={row.flowId === 0}
            onClick={() => onFilterFlow(row.flowId)}
          />
          <span className="truncate font-mono text-[0.6875rem] text-hint">{row.ifaceName}</span>
        </div>
      ),
    },
    {
      id: "download",
      label: t("connections.live.colDownload"),
      align: "right",
      sortKey: "ingress",
      priority: 0,
      widthClass: "w-24 @min-[72rem]/dataview:w-28",
      renderCell: (row) => {
        const dl = formatCompactBitRate(row.ingressBps);
        const pct = computeRateBarPct(row.ingressBps, maxRateBps);
        return (
          <div className="inline-flex flex-col items-end gap-1">
            <MetricValue
              value={dl.value}
              unit={dl.unit}
              tone={row.ingressBps > 0 ? "ink" : "hint"}
              weight={row.ingressBps > 0 ? "semibold" : "medium"}
            />
            <span aria-hidden="true" className="block h-[3px] w-12 overflow-hidden rounded-full bg-ink/8 @min-[72rem]/dataview:w-16">
              {pct > 0 ? (
                <span
                  className="ml-auto block h-full rounded-full bg-download"
                  style={{ width: `${pct}%` }}
                />
              ) : null}
            </span>
          </div>
        );
      },
    },
    {
      id: "upload",
      label: t("connections.live.colUpload"),
      align: "right",
      sortKey: "egress",
      priority: 0,
      widthClass: "w-24 @min-[72rem]/dataview:w-28",
      renderCell: (row) => {
        const ul = formatCompactBitRate(row.egressBps);
        const pct = computeRateBarPct(row.egressBps, maxRateBps);
        return (
          <div className="inline-flex flex-col items-end gap-1">
            <MetricValue value={ul.value} unit={ul.unit} tone={row.egressBps > 0 ? "muted" : "hint"} />
            <span aria-hidden="true" className="block h-[3px] w-12 overflow-hidden rounded-full bg-ink/8 @min-[72rem]/dataview:w-16">
              {pct > 0 ? (
                <span
                  className="ml-auto block h-full rounded-full bg-upload"
                  style={{ width: `${pct}%` }}
                />
              ) : null}
            </span>
          </div>
        );
      },
    },
    {
      id: "packets",
      label: t("connections.live.colPackets"),
      align: "right",
      priority: 3,
      renderCell: (row) => (
        <span className="font-mono text-[0.6875rem] whitespace-nowrap text-hint">
          {row.ingressPps === 0 && row.egressPps === 0
            ? "--"
            : `↓${formatNumber(row.ingressPps)} ↑${formatNumber(row.egressPps)}`}
        </span>
      ),
    },
    {
      id: "duration",
      label: t("connections.live.colDuration"),
      align: "right",
      sortKey: "duration",
      priority: 0,
      widthClass: "w-28",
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
          {row.srcDeviceName ? (
            <span className="truncate font-medium text-ink">{row.srcDeviceName}</span>
          ) : (
            <TruncateMiddle value={srcEp} maxLen={22} mono tone="ink" />
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-[0.6875rem] text-muted">
          {row.status !== "active" ? (
            <Badge variant="neutral" size="sm">{t(`connections.status.${row.status}`)}</Badge>
          ) : null}
          <span>{formatDurationText(t, row.durationMs)}</span>
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex min-w-0 items-center gap-1 text-muted">
          <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.8} aria-hidden="true" />
          <TruncateMiddle value={dstEp} maxLen={22} mono tone="muted" />
        </span>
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
          {row.srcDeviceName ? <span className="truncate font-mono">· {srcEp}</span> : null}
        </span>
        <span className="shrink-0 font-mono">{row.ifaceName}</span>
      </div>
    </button>
  );
}
