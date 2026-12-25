import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { DataView } from "@/components/ui/data-view/data-view";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { DataTable, type DataTableColumn } from "@/components/ui/data-view/table";
import { MeterBar } from "@/components/ui/meter-bar";
import { MetricValue } from "@/components/ui/metric-value";
import type { IfaceDirectoryEntry, IfaceRealtimeStat } from "@/lib/api/insights-meta";
import type { SortSpec } from "@/lib/domain/collection";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { formatCompactBitRate, formatNumber } from "@/lib/utils";

interface IfaceStatsViewProps {
  stats: readonly IfaceRealtimeStat[] | null;
  ifaces: Readonly<Record<number, IfaceDirectoryEntry>>;
  isLoading: boolean;
  isUnavailable: boolean;
  isError: boolean;
}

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
  sharePct: number;
}

export function IfaceStatsView({ stats, ifaces, isLoading, isUnavailable, isError }: IfaceStatsViewProps) {
  const { t, i18n } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [sort, setSort] = useState<SortSpec>({ key: "ingress", dir: "desc" });

  const { rows, totalConns } = useMemo(() => {
    const raw = stats ?? [];
    const totalBpsAll = raw.reduce((sum, item) => sum + Math.max(0, item.stats.ingress_bps) + Math.max(0, item.stats.egress_bps), 0);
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
        sharePct: totalBpsAll > 0 ? (totalBps * 100) / totalBpsAll : 0,
      };
    });

    const dir = sort.dir === "asc" ? 1 : -1;
    mapped.sort((a, b) => {
      let diff = 0;
      if (sort.key === "conns") diff = a.activeConns - b.activeConns;
      else if (sort.key === "egress") diff = a.egressBps - b.egressBps;
      else if (sort.key === "name") diff = a.name.localeCompare(b.name);
      else diff = a.ingressBps - b.ingressBps;
      return diff * dir || a.ifindex - b.ifindex;
    });

    const conns = mapped.reduce((sum, r) => sum + r.activeConns, 0);
    return { rows: mapped, totalConns: conns };
  }, [stats, ifaces, sort]);

  const toggleSort = (key: string) => {
    setSort((prev) => (prev.key === key ? { key, dir: prev.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  };

  const columns = useMemo<DataTableColumn<IfaceMetricRow>[]>(
    () => [
      {
        id: "iface",
        label: t("connections.iface.colIface"),
        sortKey: "name",
        priority: 0,
        renderCell: (row) => (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-medium text-ink">{row.name}</span>
            <span className="font-mono text-[0.6875rem] text-hint">
              {t("connections.iface.indexTag", { index: row.ifindex })}
            </span>
          </div>
        ),
      },
      {
        id: "role",
        label: t("connections.iface.colRole"),
        priority: 1,
        renderCell: (row) => (
          <Badge variant={row.role === "wan" ? "accent" : "neutral"} size="sm">
            {t(
              row.role === "wan"
                ? "connections.iface.roleWan"
                : row.role === "lan"
                  ? "connections.iface.roleLan"
                  : "connections.iface.roleOther",
            )}
          </Badge>
        ),
      },
      {
        id: "conns",
        label: t("connections.iface.colConns"),
        align: "right",
        sortKey: "conns",
        priority: 0,
        renderCell: (row) => <span className="text-xs font-medium text-ink">{formatNumber(row.activeConns)}</span>,
      },
      {
        id: "ingress",
        label: t("connections.iface.colDownload"),
        align: "right",
        sortKey: "ingress",
        priority: 0,
        renderCell: (row) => {
          const dl = formatCompactBitRate(row.ingressBps);
          return <MetricValue value={dl.value} unit={dl.unit} weight="semibold" />;
        },
      },
      {
        id: "egress",
        label: t("connections.iface.colUpload"),
        align: "right",
        sortKey: "egress",
        priority: 1,
        renderCell: (row) => {
          const ul = formatCompactBitRate(row.egressBps);
          return <MetricValue value={ul.value} unit={ul.unit} tone="muted" />;
        },
      },
      {
        id: "packets",
        label: t("connections.iface.colPackets"),
        align: "right",
        priority: 2,
        renderCell: (row) => (
          <span className="text-xs whitespace-nowrap text-muted">
            {`↓ ${t("connections.ip.ppsUnit", { count: formatNumber(row.ingressPps) })} · ↑ ${t("connections.ip.ppsUnit", { count: formatNumber(row.egressPps) })}`}
          </span>
        ),
      },
      {
        id: "share",
        label: t("connections.iface.colShare"),
        priority: 2,
        widthClass: "w-32",
        renderCell: (row) => (
          <MeterBar
            size="sm"
            percent={row.sharePct}
            segments={[
              { tone: "download", value: row.ingressBps },
              { tone: "upload", value: row.egressBps },
            ]}
            gap="hairline"
          />
        ),
      },
      {
        id: "updated",
        label: t("connections.iface.colUpdated"),
        align: "right",
        priority: 3,
        renderCell: (row) => (
          <span className="font-mono text-xs text-hint">
            {row.lastReportTime > 0 ? new Date(row.lastReportTime).toLocaleTimeString(i18n.language, { hour12: false }) : "--"}
          </span>
        ),
      },
    ],
    [i18n.language, t],
  );

  return (
    <DataView
      variant="embedded"
      dataSlot="connections-iface-view"
      header={
        <span className="text-xs text-hint tabular-nums">
          {t("connections.iface.totalSummary", {
            count: formatNumber(rows.length),
            conns: formatNumber(totalConns),
          })}
        </span>
      }
    >
      {isLoading ? (
        <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
      ) : isUnavailable ? (
        <EmptyResult kind="empty" title={t("connections.iface.unavailableTitle")} />
      ) : isError ? (
        <div className="py-10 text-center text-xs text-muted">
          <p className="font-medium text-ink">{t("connections.loadErrorTitle")}</p>
          <p className="mt-1">{t("connections.loadErrorDesc")}</p>
        </div>
      ) : rows.length === 0 ? (
        <EmptyResult kind="empty" title={t("connections.iface.empty")} />
      ) : isDesktop ? (
        <DataTable
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          sort={sort}
          onToggleSort={toggleSort}
        />
      ) : (
        <DataList
          rows={rows}
          getRowId={(row) => row.id}
          renderItem={(row) => (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <span className="font-mono text-xs font-medium text-ink">{row.name}</span>
                  <Badge variant={row.role === "wan" ? "accent" : "neutral"} size="sm">
                    {t(
                      row.role === "wan"
                        ? "connections.iface.roleWan"
                        : row.role === "lan"
                          ? "connections.iface.roleLan"
                          : "connections.iface.roleOther",
                    )}
                  </Badge>
                </span>
                <span className="text-xs text-muted">
                  {t("insights.traffic.connectionsCount", { count: row.activeConns })}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <RateStack download={row.ingressBps} upload={row.egressBps} unitMode="bps" />
                <span className="font-mono text-[0.6875rem] text-hint">
                  {`↓ ${formatNumber(row.ingressPps)} / ↑ ${formatNumber(row.egressPps)}`}
                </span>
              </div>
              <MeterBar
                size="sm"
                percent={row.sharePct}
                segments={[
                  { tone: "download", value: row.ingressBps },
                  { tone: "upload", value: row.egressBps },
                ]}
                gap="hairline"
              />
            </div>
          )}
        />
      )}
    </DataView>
  );
}
