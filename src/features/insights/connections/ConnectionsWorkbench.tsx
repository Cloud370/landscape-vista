import { useMemo, useState } from "react";
import { Activity, AlertTriangle, CircleAlert, RefreshCw } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import type { ConnectSortKey, SortOrder } from "@/lib/api/insights-meta";
import { formatBitRate, formatBitRateInline, formatCompactBytes, formatNumber } from "@/lib/utils";
import { ConnectionDetailModal } from "./ConnectionDetailModal";
import { HistoryConnectionsView } from "./HistoryConnectionsView";
import { IfaceStatsView } from "./IfaceStatsView";
import { IpStatsView } from "./IpStatsView";
import { LiveConnectionsView } from "./LiveConnectionsView";
import {
  CONNECTIONS_TABS,
  parseConnectionsTab,
  readInitialHistoryFiltersFromParams,
  type ConnectionDetailItem,
  type ConnectionsTabId,
  type HistoryConnectionRow,
  type HistoryFilterDraft,
  type HistoryRangeKey,
  type LiveConnectionRow,
} from "./model";
import { useConnectionsData } from "./useConnectionsData";

const HISTORY_PAGE_SIZE = 50;

type SelectedConnectionRef =
  | { kind: "live"; id: string; fallback: LiveConnectionRow }
  | { kind: "history"; row: HistoryConnectionRow };

export function ConnectionsWorkbench() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = parseConnectionsTab(searchParams.get("tab"));

  const historyDeepLinkSig = `${searchParams.get("tab") ?? ""}|${searchParams.get("src") ?? ""}|${searchParams.get("dst") ?? ""}|${searchParams.get("flow") ?? ""}|${searchParams.get("proto") ?? ""}|${searchParams.get("range") ?? ""}`;
  const [lastHistoryDeepLinkSig, setLastHistoryDeepLinkSig] = useState(historyDeepLinkSig);
  const [historyFilters, setHistoryFilters] = useState<HistoryFilterDraft>(() =>
    readInitialHistoryFiltersFromParams(searchParams),
  );
  const [historySort, setHistorySort] = useState<{ key: ConnectSortKey; order: SortOrder }>({
    key: "time",
    order: "desc",
  });
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyAnchorMs, setHistoryAnchorMs] = useState(() => Date.now());

  if (lastHistoryDeepLinkSig !== historyDeepLinkSig) {
    setLastHistoryDeepLinkSig(historyDeepLinkSig);
    if (activeTab === "history") {
      setHistoryFilters(readInitialHistoryFiltersFromParams(searchParams));
      setHistoryOffset(0);
      setHistoryAnchorMs(Date.now());
    }
  }

  const [ipDirection, setIpDirection] = useState<"source" | "destination">("source");
  const [ipScope, setIpScope] = useState<"live" | "history">("live");
  const [ipHistoryRange, setIpHistoryRange] = useState<HistoryRangeKey>("1h");
  const [ipSort, setIpSort] = useState<{ key: "ingress" | "egress"; order: SortOrder }>({
    key: "ingress",
    order: "desc",
  });
  const [ipHistoryAnchorMs, setIpHistoryAnchorMs] = useState(() => Date.now());

  const [selectedRef, setSelectedRef] = useState<SelectedConnectionRef | null>(null);

  const vm = useConnectionsData({
    activeTab,
    historyFilters,
    historySort,
    historyOffset,
    historyPageSize: HISTORY_PAGE_SIZE,
    historyAnchorMs,
    ipDirection,
    ipScope,
    ipHistoryRange,
    ipSort,
    ipHistoryAnchorMs,
  });

  // Keep latest observed snapshot when live row refreshes; close cleanly if live data becomes unavailable.
  const freshLiveRow =
    selectedRef?.kind === "live" && vm.liveRows
      ? vm.liveRows.find((row) => row.id === selectedRef.id) ?? null
      : null;

  if (selectedRef?.kind === "live" && freshLiveRow && freshLiveRow !== selectedRef.fallback) {
    setSelectedRef({ kind: "live", id: selectedRef.id, fallback: freshLiveRow });
  }

  const resolvedDetail = useMemo<{ item: ConnectionDetailItem | null; endedFromLive: boolean }>(() => {
    if (!selectedRef) return { item: null, endedFromLive: false };
    if (selectedRef.kind === "history") return { item: selectedRef.row, endedFromLive: false };
    if (vm.liveRows === null) return { item: null, endedFromLive: false };
    if (freshLiveRow) return { item: freshLiveRow, endedFromLive: false };
    return { item: selectedRef.fallback, endedFromLive: true };
  }, [selectedRef, vm.liveRows, freshLiveRow]);

  const tabOptions = useMemo<SegmentedOption<ConnectionsTabId>[]>(
    () => CONNECTIONS_TABS.map((tab) => ({ value: tab, label: t(`connections.tabs.${tab}`) })),
    [t],
  );

  const handleTabChange = (nextTab: ConnectionsTabId) => {
    if (nextTab === "history") setHistoryAnchorMs(Date.now());
    if (nextTab === "ip" && ipScope === "history") setIpHistoryAnchorMs(Date.now());
    const next = new URLSearchParams(searchParams);
    if (nextTab === "live") next.delete("tab");
    else next.set("tab", nextTab);
    setSearchParams(next, { replace: true });
  };

  const handleFilterConnectionsByIp = (ip: string, direction: "source" | "destination") => {
    if (activeTab === "history") {
      setHistoryFilters((prev) => ({
        ...prev,
        srcIp: direction === "source" ? ip : prev.srcIp,
        dstIp: direction === "destination" ? ip : prev.dstIp,
      }));
      setHistoryOffset(0);
      setHistoryAnchorMs(Date.now());
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    next.delete("q");
    next.delete("src");
    next.delete("dst");
    next.set(direction === "source" ? "src" : "dst", ip);
    setSearchParams(next, { replace: false });
  };

  const handleInspectDeviceTraffic = (ip: string) => {
    navigate(`/insights/traffic?ip=${encodeURIComponent(ip)}`);
  };

  const handleRefresh = () => {
    if (activeTab === "history") setHistoryAnchorMs(Date.now());
    else if (activeTab === "ip" && ipScope === "history") setIpHistoryAnchorMs(Date.now());
    vm.refreshActive();
  };

  const summary = vm.liveSummary;
  const dlRate = summary ? formatBitRate(summary.totalDownloadBps) : null;
  const ulRate = summary ? formatBitRate(summary.totalUploadBps) : null;
  const dlGlobal = vm.globalStats ? formatCompactBytes(vm.globalStats.total_ingress_bytes) : null;
  const ulGlobal = vm.globalStats ? formatCompactBytes(vm.globalStats.total_egress_bytes) : null;

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 lg:px-7">
      <section
        data-slot="connections-workbench"
        aria-busy={vm.isFetchingActive}
        className="rounded-card border border-hairline bg-surface shadow-card"
      >
        {/* Unified Hero Top Bar: display-grade active connections + unified active metrics + 4-tab switch */}
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-3.5 sm:px-5 lg:items-center lg:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2.5">
            <div className="flex items-center gap-2">
              <Activity className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
              <h1 className="text-sm font-semibold tracking-tight text-ink">
                <GuideHoverCard
                  topic="connectionsLive"
                  facts={
                    summary
                      ? [
                          { label: t("connections.stats.active"), value: formatNumber(summary.activeCount) },
                          {
                            label: t("connections.stats.throughput"),
                            value: `${formatBitRateInline(summary.totalDownloadBps)} / ${formatBitRateInline(summary.totalUploadBps)}`,
                          },
                          ...(summary.inactiveCount > 0
                            ? [{ label: t("connections.stats.snapshotTotal"), value: formatNumber(summary.totalCount) }]
                            : []),
                        ]
                      : []
                  }
                >
                  {t("connections.title")}
                </GuideHoverCard>
              </h1>
            </div>

            {vm.collectorDisabled || vm.liveUnavailable ? (
              <Badge variant="warn" size="sm">
                {t("connections.stats.unavailable")}
              </Badge>
            ) : summary && dlRate && ulRate ? (
              <div
                data-slot="connections-global-strip"
                className="flex flex-wrap items-center gap-x-4 gap-y-2 tabular-nums"
              >
                {/* Display-grade active count hero */}
                <div className="flex items-baseline gap-2">
                  <strong className="font-mono text-[1.75rem] leading-none font-semibold tracking-tight text-ink sm:text-[2rem]">
                    {formatNumber(summary.activeCount)}
                  </strong>
                  <div className="flex flex-col text-[0.6875rem] leading-tight">
                    <span className="font-medium text-muted">{t("connections.stats.active")}</span>
                    {summary.inactiveCount > 0 ? (
                      <span className="text-hint">
                        {t("connections.stats.inactiveNote", { count: formatNumber(summary.inactiveCount) })}
                      </span>
                    ) : null}
                  </div>
                </div>

                <span aria-hidden="true" className="hidden h-7 w-px bg-hairline sm:block" />

                {/* Active real-time download / upload throughput */}
                <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      <StatusDot tone="download" size="sm" />
                      <span>↓</span>
                    </span>
                    <MetricValue value={dlRate.value} unit={dlRate.unit} size="xl" weight="semibold" />
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      <StatusDot tone="upload" size="sm" />
                      <span>↑</span>
                    </span>
                    <MetricValue value={ulRate.value} unit={ulRate.unit} size="xl" tone="muted" weight="semibold" />
                  </div>
                </div>

                <span aria-hidden="true" className="hidden h-7 w-px bg-hairline md:block" />

                {/* Strictly active protocol composition (tcp + udp + other === activeCount) */}
                <div className="hidden flex-wrap items-center gap-x-3 gap-y-0.5 text-xs md:flex">
                  <span className="inline-flex items-center gap-1.5 text-muted">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-tcp" />
                    <span>{t("connections.proto.tcp")}</span>
                    <strong className="font-medium text-ink">{formatNumber(summary.tcpCount)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-muted">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-udp" />
                    <span>{t("connections.proto.udp")}</span>
                    <strong className="font-medium text-ink">{formatNumber(summary.udpCount)}</strong>
                  </span>
                  {summary.otherCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-hint">
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-muted/40" />
                      <span>{t("connections.stats.otherProto", { count: formatNumber(summary.otherCount) })}</span>
                    </span>
                  ) : null}
                  {vm.globalStats && dlGlobal && ulGlobal ? (
                    <span className="hidden text-[0.6875rem] text-hint 2xl:inline">
                      {`· ${t("connections.stats.persistedTotal", { count: formatNumber(vm.globalStats.total_connect_count) })}`}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              options={tabOptions}
              value={activeTab}
              onChange={handleTabChange}
              ariaLabel={t("connections.tabsLabel")}
            />
            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-action="refresh-connections"
              disabled={vm.isFetchingActive}
              onClick={handleRefresh}
            >
              <RefreshCw
                className={`size-3.5 ${vm.isFetchingActive ? "motion-safe:animate-spin" : ""}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {t("connections.refresh")}
            </Button>
          </div>
        </div>

        {vm.partialCollectorWarning ? (
          <div
            data-slot="metric-status-warning"
            role="status"
            className="mx-4 mb-3 flex items-start gap-2 rounded-[8px] border border-warn/25 bg-warn-soft px-3 py-2 text-xs text-warn sm:mx-5 lg:mx-6"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span>{t("connections.partialCollectorWarning")}</span>
          </div>
        ) : null}

        {/* Sub-view content */}
        {vm.collectorDisabled ? (
          <div
            data-slot="connections-collector-disabled"
            role="status"
            className="flex flex-col items-center gap-2 border-t border-hairline px-5 py-12 text-center"
          >
            <CircleAlert className="size-5 text-warn" strokeWidth={1.7} aria-hidden="true" />
            <p className="text-sm font-medium text-ink">{t("connections.collectorDisabledTitle")}</p>
            <p className="max-w-lg text-xs leading-relaxed text-muted">{t("connections.collectorDisabledDesc")}</p>
          </div>
        ) : activeTab === "live" ? (
          <LiveConnectionsView
            rows={vm.liveRows ?? []}
            flows={vm.flows}
            isLoading={vm.liveLoading}
            isUnavailable={vm.liveUnavailable}
            isError={vm.liveError}
            onRetry={handleRefresh}
            onSelectRow={(row) => setSelectedRef({ kind: "live", id: row.id, fallback: row })}
          />
        ) : activeTab === "history" ? (
          <HistoryConnectionsView
            persistenceState={vm.historyState}
            rows={vm.historyRows}
            total={vm.historyTotal}
            globalStats={vm.globalStats}
            flows={vm.flows}
            filters={historyFilters}
            sort={historySort}
            offset={historyOffset}
            pageSize={HISTORY_PAGE_SIZE}
            isLoading={vm.historyLoading}
            isFetching={vm.historyFetching}
            isError={vm.historyError}
            onRetryProbes={vm.retryProbes}
            onChangeFilters={(next) => {
              setHistoryFilters(next);
              setHistoryOffset(0);
              setHistoryAnchorMs(Date.now());
            }}
            onChangeSort={(next) => {
              setHistorySort(next);
              setHistoryOffset(0);
            }}
            onChangeOffset={setHistoryOffset}
            onSelectRow={(row) => setSelectedRef({ kind: "history", row })}
          />
        ) : activeTab === "ip" ? (
          <IpStatsView
            direction={ipDirection}
            scope={vm.effectiveIpScope}
            historyAvailable={vm.historyAvailable}
            historyRange={ipHistoryRange}
            sort={ipSort}
            data={vm.ipStats}
            deviceByIp={vm.deviceByIp}
            isLoading={vm.ipLoading}
            isUnavailable={vm.ipUnavailable}
            isError={vm.ipError}
            onChangeDirection={setIpDirection}
            onChangeScope={(nextScope) => {
              setIpScope(nextScope);
              if (nextScope === "history") setIpHistoryAnchorMs(Date.now());
            }}
            onChangeHistoryRange={(nextRange) => {
              setIpHistoryRange(nextRange);
              setIpHistoryAnchorMs(Date.now());
            }}
            onChangeSort={setIpSort}
            onFilterConnections={handleFilterConnectionsByIp}
            onInspectTraffic={handleInspectDeviceTraffic}
          />
        ) : (
          <IfaceStatsView
            stats={vm.ifaceStats}
            ifaces={vm.ifaces}
            isLoading={vm.ifaceLoading}
            isUnavailable={vm.ifaceUnavailable}
            isError={vm.ifaceError}
          />
        )}
      </section>

      <ConnectionDetailModal
        item={resolvedDetail.item}
        endedFromLive={resolvedDetail.endedFromLive}
        onClose={() => setSelectedRef(null)}
        onFilterBySource={(srcIp) => handleFilterConnectionsByIp(srcIp, "source")}
        onInspectDeviceTraffic={handleInspectDeviceTraffic}
      />
    </div>
  );
}
