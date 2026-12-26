import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { ledgerText } from "@/components/ui/table";
import { LedgerFrame, ledgerGridRow } from "@/components/ui/ledger-frame";
import { ScopePicker } from "@/components/ui/scope-picker";
import type { WorkbenchBar } from "@/components/ui/workbench-bar";
import { StatusDot } from "@/components/ui/status-dot";
import type { IfaceDirectoryEntry, IfaceRealtimeStat } from "@/lib/api/insights-meta";
import { formatCompactBitRate, formatNumber } from "@/lib/utils";

interface IfaceStatsViewProps {
  renderBar: (controls?: ComponentProps<typeof WorkbenchBar>) => ReactNode;
  warning: ReactNode;
  stats: readonly IfaceRealtimeStat[] | null;
  ifaces: Readonly<Record<number, IfaceDirectoryEntry>>;
  isLoading: boolean;
  isUnavailable: boolean;
  isError: boolean;
}

type IfaceSortKey = "total" | "ingress" | "egress" | "conns";

interface IfaceMetricRow {
  id: string;
  ifindex: number;
  name: string;
  role: "wan" | "lan" | "other";
  activeConns: number;
  ingressBps: number;
  egressBps: number;
  totalBps: number;
  ingressPps: number;
  egressPps: number;
  lastReportTime: number;
  relativePeakPct: number;
  downloadPeakPct: number;
  uploadPeakPct: number;
}

export function IfaceStatsView({ renderBar, warning, stats, ifaces, isLoading, isUnavailable, isError }: IfaceStatsViewProps) {
  const { t, i18n } = useTranslation();
  const [sortKey, setSortKey] = useState<IfaceSortKey>("total");
  const [ifaceScope, setIfaceScope] = useState("all");

  const sortOptions = useMemo<{ value: IfaceSortKey; label: string }[]>(
    () => [
      { value: "total", label: t("connections.iface.sortTotal") },
      { value: "ingress", label: t("connections.iface.colDownload") },
      { value: "egress", label: t("connections.iface.colUpload") },
      { value: "conns", label: t("connections.iface.colConns") },
    ],
    [t],
  );

  const { rows, totalConns, peakBps } = useMemo(() => {
    const raw = stats ?? [];
    const peak = raw.reduce(
      (max, item) => Math.max(max, Math.max(0, item.stats.ingress_bps) + Math.max(0, item.stats.egress_bps)),
      0,
    );

    const mapped: IfaceMetricRow[] = raw.map((item) => {
      const meta = ifaces[item.ifindex];
      const ingressBps = Math.max(0, item.stats.ingress_bps);
      const egressBps = Math.max(0, item.stats.egress_bps);
      const totalBps = ingressBps + egressBps;
      return {
        id: String(item.ifindex),
        ifindex: item.ifindex,
        name: meta?.name ?? `#${item.ifindex}`,
        role: meta?.role ?? "other",
        activeConns: Math.max(0, item.stats.active_conns),
        ingressBps,
        egressBps,
        totalBps,
        ingressPps: Math.max(0, item.stats.ingress_pps),
        egressPps: Math.max(0, item.stats.egress_pps),
        lastReportTime: item.last_report_time,
        relativePeakPct: peak > 0 ? Math.round((totalBps * 100) / peak) : 0,
        downloadPeakPct: peak > 0 ? (ingressBps * 100) / peak : 0,
        uploadPeakPct: peak > 0 ? (egressBps * 100) / peak : 0,
      };
    });

    mapped.sort((a, b) => {
      const diff =
        sortKey === "conns"
          ? b.activeConns - a.activeConns
          : sortKey === "ingress"
            ? b.ingressBps - a.ingressBps
            : sortKey === "egress"
              ? b.egressBps - a.egressBps
              : b.totalBps - a.totalBps;
      return diff || a.ifindex - b.ifindex;
    });

    const conns = mapped.reduce((sum, r) => sum + r.activeConns, 0);
    return { rows: mapped, totalConns: conns, peakBps: peak };
  }, [stats, ifaces, sortKey]);

  const peakFormatted = peakBps > 0 ? formatCompactBitRate(peakBps) : null;

  const visibleRows = ifaceScope === "all" ? rows : rows.filter((row) => row.id === ifaceScope);

  return (
    <>
      {renderBar({
        scope: (
          <div className="flex min-w-0 items-center gap-1.5">
            <ScopePicker label={t("connections.detail.iface")} value={ifaceScope} onChange={setIfaceScope}
              all={{ value: "all", label: t("connections.iface.all") }}
              options={rows.map((row) => ({ value: row.id, label: row.name, code: `#${row.ifindex}` }))} />
            <ScopePicker label={t("connections.iface.sortLabel")} value={sortKey} options={sortOptions} onChange={setSortKey} />
          </div>
        ),
      })}
      {warning}
      <div data-slot="connections-iface-view">
        <LedgerFrame label={t("connections.tabs.iface")}
          headerClassName="flex justify-between gap-2 px-3"
          header={rows.length > 0 && (
            <>
              <span className="flex min-w-0 items-center gap-1.5">
                <GuideHoverCard
                  topic="ifaceIpStats"
                  facts={[
                    { label: t("connections.tabs.iface"), value: formatNumber(rows.length) },
                    { label: t("connections.iface.colConns"), value: formatNumber(totalConns) },
                    ...(peakFormatted ? [{ label: t("connections.iface.relativePeakLabel"), value: `${peakFormatted.value} ${peakFormatted.unit}` }] : []),
                  ]}
                >
                  <span className="truncate">{t("connections.iface.totalSummary", {
                    count: formatNumber(rows.length), conns: formatNumber(totalConns),
                  })}</span>
                </GuideHoverCard>
              </span>
              <span className="hidden truncate sm:inline">{peakFormatted
                ? t("connections.iface.relativePeakCaption", { peak: `${peakFormatted.value} ${peakFormatted.unit}` })
                : t("connections.iface.relativePeakLabel")}</span>
            </>
          )}>
      {isLoading ? (
        <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
      ) : isUnavailable ? (
        <EmptyResult kind="empty" title={t("connections.iface.unavailableTitle")} />
      ) : isError ? (
        <div className="py-10 text-center text-xs text-muted">
          <p className="font-medium text-ink">{t("connections.loadErrorTitle")}</p>
          <p className="mt-1">{t("connections.loadErrorDesc")}</p>
        </div>
      ) : visibleRows.length === 0 ? (
        <EmptyResult kind="empty" title={t("connections.iface.empty")} />
      ) : (
        <div
          data-slot="iface-pressure-pipes"
          className="divide-y divide-hairline border-t border-hairline tabular-nums"
        >
          {visibleRows.map((row) => {
            const dl = formatCompactBitRate(row.ingressBps);
            const ul = formatCompactBitRate(row.egressBps);
            const isIdle = row.totalBps <= 0;
            const roleLabel = t(
              row.role === "wan"
                ? "connections.iface.roleWan"
                : row.role === "lan"
                  ? "connections.iface.roleLan"
                  : "connections.iface.roleOther",
            );
            const updated =
              row.lastReportTime > 0
                ? new Date(row.lastReportTime).toLocaleTimeString(i18n.language, { hour12: false })
                : "--";

            return (
              <div
                key={row.id}
                data-ledger-row=""
                className={`${ledgerGridRow} flex flex-col gap-2.5 py-3.5 transition-colors lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)_17rem] lg:items-center lg:gap-5 lg:py-2`}
              >
                {/* Left: Interface identity, zone & active connections */}
                <div className="flex items-center justify-between gap-2 lg:block">
                  <div className="flex items-center gap-2">
                    <span className={ledgerText.name}>{row.name}</span>
                    <Badge variant={row.role === "wan" ? "accent" : "neutral"} size="sm">
                      {roleLabel}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-[0.6875rem] text-hint lg:mt-1">
                    <span className="font-mono">{t("connections.iface.indexTag", { index: row.ifindex })}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t("connections.iface.activeConnsInline", { count: formatNumber(row.activeConns) })}</span>
                  </div>
                </div>

                {/* Center: Precision Horizontal Pressure Pipe (strictly relative to current peak) */}
                <div className="min-w-0 space-y-1.5">
                  <div className="relative h-4 w-full overflow-hidden rounded-control border border-hairline bg-surface-subtle/75">
                    {/* Calibrated 25% / 50% / 75% reference tick hairlines */}
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-hairline/70" />
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-hairline/70" />
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-hairline/70" />

                    {!isIdle ? (
                      <div className="relative flex h-full w-full items-stretch">
                        {row.downloadPeakPct > 0 ? (
                          <span
                            className="vista-smooth-bar h-full bg-download/85"
                            style={{ width: `${Math.max(1.2, row.downloadPeakPct)}%` }}
                          />
                        ) : null}
                        {row.uploadPeakPct > 0 ? (
                          <span
                            className="vista-smooth-bar h-full border-l border-surface/80 bg-upload/85"
                            style={{ width: `${Math.max(1.2, row.uploadPeakPct)}%` }}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-hint">
                    <span>
                      {t("connections.iface.relativePeakRatio", { pct: row.relativePeakPct })}
                    </span>
                    <span className="font-mono">
                      {`↓ ${t("connections.ip.ppsUnit", { count: formatNumber(row.ingressPps) })} · ↑ ${t("connections.ip.ppsUnit", { count: formatNumber(row.egressPps) })}`}
                    </span>
                  </div>
                </div>

                {/* Right: Live ↓/↑ bps & last report time */}
                <div className="flex items-baseline justify-between gap-3 lg:flex-col lg:items-end lg:gap-1">
                  <div className="flex items-baseline gap-3">
                    <span className="inline-flex items-baseline gap-1.5">
                      <StatusDot tone="download" size="sm" />
                      <MetricValue
                        value={dl.value}
                        unit={dl.unit}
                        tone={row.ingressBps > 0 ? "ink" : "hint"}
                        weight={row.ingressBps > 0 ? "semibold" : "medium"}
                      />
                    </span>
                    <span className="inline-flex items-baseline gap-1.5">
                      <StatusDot tone="upload" size="sm" />
                      <MetricValue
                        value={ul.value}
                        unit={ul.unit}
                        tone={row.egressBps > 0 ? "muted" : "hint"}
                      />
                    </span>
                  </div>
                  <span className="font-mono text-[0.6875rem] text-hint">{updated}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </LedgerFrame>
      </div>
    </>
  );
}
