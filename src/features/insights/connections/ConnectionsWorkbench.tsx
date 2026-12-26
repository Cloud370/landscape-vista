import { RefreshButton } from "@/components/ui/refresh-button";
import { lazy, Suspense, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { AlertTriangle, CircleAlert } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import type { ConnectSortKey, SortOrder } from "@/lib/api/insights-meta";
import type { TopDeviceSummary } from "@/lib/domain/overview";
import { normalizeIp } from "@/lib/domain/flow-identity";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { formatBitRateInline, formatNumber } from "@/lib/utils";
import { ConnectionDetailModal } from "./ConnectionDetailModal";
import { HistoryConnectionsView } from "./HistoryConnectionsView";
import { IfaceStatsView } from "./IfaceStatsView";
import { IpStatsView } from "./IpStatsView";
import { LiveConnectionsView } from "./LiveConnectionsView";
import {
  CONNECTIONS_TABS,
  EMPTY_HISTORY_FILTERS,
  parseConnectionsTab,
  readInitialHistoryFiltersFromParams,
  readHistoryAnchorFromParams,
  readHistoryExactFromParams,
  writeHistoryLink,
  type ConnectionDetailItem,
  type ConnectionsTabId,
  type HistoryConnectionRow,
  type HistoryFilterDraft,
  type HistoryRangeKey,
  type LiveConnectionRow,
} from "./model";
import { useConnectionsData } from "./useConnectionsData";

const DeviceDetailDrawer = lazy(() =>
  import("@/features/overview/DeviceDetailDrawer").then(({ DeviceDetailDrawer }) => ({ default: DeviceDetailDrawer })),
);

const HISTORY_PAGE_SIZE = 50;

type SelectedConnectionRef =
  | { kind: "live"; id: string; fallback: LiveConnectionRow }
  | { kind: "history"; row: HistoryConnectionRow };

export function ConnectionsWorkbench() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const guide = searchParams.get("guide");
  const rawTab = searchParams.get("tab");
  const guideTab = guide === "connectionHistory" ? "history" : guide === "ifaceIpStats" ? "iface" : null;
  const activeTab: ConnectionsTabId = guideTab ?? (rawTab ? parseConnectionsTab(rawTab) : "live");
  useEffect(() => {
    if (!guideTab || guideTab === rawTab) return;
    const next = new URLSearchParams(searchParams);
    next.set("tab", guideTab);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }, [guideTab, rawTab, searchParams, setSearchParams]);
  const narrowTabs = useMediaQuery("(max-width: 389px)");

  const historyFilters = useMemo(() => readInitialHistoryFiltersFromParams(searchParams), [searchParams]);
  const historyExact = useMemo(() => readHistoryExactFromParams(searchParams), [searchParams]);
  const historyDeepLinkSig = JSON.stringify([activeTab, historyFilters, historyExact, searchParams.get("end")]);
  const [lastHistoryDeepLinkSig, setLastHistoryDeepLinkSig] = useState(historyDeepLinkSig);
  const [historySort, setHistorySort] = useState<{ key: ConnectSortKey; order: SortOrder }>({
    key: "time",
    order: "desc",
  });
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyAnchorMs, setHistoryAnchorMs] = useState(() => readHistoryAnchorFromParams(searchParams));

  if (lastHistoryDeepLinkSig !== historyDeepLinkSig) {
    setLastHistoryDeepLinkSig(historyDeepLinkSig);
    if (activeTab === "history") {
      setHistoryOffset(0);
      setHistoryAnchorMs(readHistoryAnchorFromParams(searchParams));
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

  const [selectedDevice, setSelectedDevice] = useState<TopDeviceSummary | null>(null);
  const [selectedRef, setSelectedRef] = useState<SelectedConnectionRef | null>(null);

  const vm = useConnectionsData({
    activeTab,
    historyFilters,
    historyExact,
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

  const tabOptions = useMemo(
    () => CONNECTIONS_TABS.map((tab) => ({
      value: tab,
      label: narrowTabs && (tab === "live" || tab === "history")
        ? t(`connections.tabsCompact.${tab}`)
        : t(`connections.tabs.${tab}`),
    })),
    [narrowTabs, t],
  );

  const handleTabChange = (nextTab: ConnectionsTabId) => {
    const next = new URLSearchParams(searchParams);
    if (guideTab && guideTab !== nextTab) next.delete("guide");
    if (nextTab === "live") {
      next.delete("tab");
      next.delete("end");
    } else {
      next.set("tab", nextTab);
    }
    setSearchParams(next, { replace: true });
  };

  const setHistoryFilters = (
    filters: HistoryFilterDraft,
    end = historyAnchorMs,
    exact?: "src" | "dst" | null,
  ) => {
    setSearchParams(writeHistoryLink(searchParams, filters, end, exact), { replace: true });
  };

  const handleFilterConnectionsByIp = (ip: string, direction: "source" | "destination") => {
    const key = direction === "source" ? "srcIp" : "dstIp";
    const exact = direction === "source" ? "src" : "dst";
    if (activeTab === "ip" && vm.effectiveIpScope === "history") {
      const filters = { ...EMPTY_HISTORY_FILTERS, range: ipHistoryRange, [key]: ip };
      setSearchParams(writeHistoryLink(new URLSearchParams(), filters, ipHistoryAnchorMs, exact));
    } else if (activeTab === "history") {
      setHistoryFilters({ ...historyFilters, [key]: ip }, historyAnchorMs, exact);
    } else {
      const next = new URLSearchParams(searchParams);
      for (const param of ["tab", "end", "q", "src", "dst"]) next.delete(param);
      next.set(direction === "source" ? "src" : "dst", ip);
      setSearchParams(next);
    }
  };

  const handleInspectDeviceTraffic = (ip: string) => {
    navigate(`/insights/traffic?ip=${encodeURIComponent(ip)}`);
  };

  const handleRefresh = () => {
    const refreshWindow = activeTab === "history" && vm.historyAvailable
      || activeTab === "ip" && vm.effectiveIpScope === "history";
    if (refreshWindow) {
      const end = Date.now();
      const preservedExact = historyExact.exactSrcIp ? "src" : historyExact.exactDstIp ? "dst" : null;
      if (activeTab === "history") setHistoryFilters(historyFilters, end, preservedExact);
      else setIpHistoryAnchorMs(end);
    }
    return vm.refreshActive(refreshWindow);
  };

  const summary = vm.liveSummary;
  const views = (
    <WorkbenchViewTabs label={t("connections.tabsLabel")} items={tabOptions} value={activeTab} onChange={handleTabChange} />
  );
  const refresh = (
    <RefreshButton label={t("connections.refresh")} action="refresh-connections" onRefresh={handleRefresh} />
  );
  const liveSummary = summary && (
    <GuideHoverCard topic="connectionsLive" facts={[
      { label: t("connections.stats.active"), value: formatNumber(summary.activeCount) },
      { label: t("overview.download"), value: formatBitRateInline(summary.totalDownloadBps) },
      { label: t("overview.upload"), value: formatBitRateInline(summary.totalUploadBps) },
      { label: t("connections.proto.tcp"), value: formatNumber(summary.tcpCount) },
      { label: t("connections.proto.udp"), value: formatNumber(summary.udpCount) },
      { label: t("connections.stats.snapshotTotal"), value: formatNumber(summary.totalCount) },
    ]}>
      {t("connections.title")}
    </GuideHoverCard>
  );
  const warning = vm.partialCollectorWarning ? (
    <div data-slot="metric-status-warning" role="status"
      className="flex items-start gap-2 border-b border-warn/25 bg-warn-soft px-3 py-2 text-xs text-warn">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      <span>{t("connections.partialCollectorWarning")}</span>
    </div>
  ) : null;
  const defaultHeadingTitle =
    activeTab === "live"
      ? (
          <span data-slot="connections-global-strip">
            {liveSummary ?? <GuideHoverCard topic="connectionsLive" facts={[]}>{t("connections.title")}</GuideHoverCard>}
          </span>
        )
      : activeTab === "history"
        ? <GuideHoverCard topic="connectionHistory" facts={[]}>{t("connections.title")}</GuideHoverCard>
        : <GuideHoverCard topic="ifaceIpStats" facts={[]}>{t("connections.title")}</GuideHoverCard>;
  const renderBar = ({
    actions,
    headingGuide,
    ...controls
  }: ComponentProps<typeof WorkbenchBar> & { headingGuide?: ReactNode } = {}) => (
    <WorkbenchBar
      heading={
        <h1 className="text-sm font-semibold text-ink">
          {headingGuide ?? defaultHeadingTitle}
        </h1>
      }
      views={views}
      {...controls}
      actions={<>{actions}{refresh}</>}
    />
  );
  const matchedDevice = (address: string) => vm.connectionDevicesByIp.get(normalizeIp(address));

  return (
    <section data-slot="connections-workbench" aria-busy={vm.isFetchingActive}>
      <WorkspaceFrame bar={vm.collectorDisabled ? renderBar() : undefined}>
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
            headingGuide={
              <span data-slot="connections-global-strip">
                {liveSummary ?? <GuideHoverCard topic="connectionsLive" facts={[]}>{t("connections.title")}</GuideHoverCard>}
              </span>
            }
            views={views}
            actions={refresh}
            warning={warning}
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
            renderBar={renderBar}
            warning={warning}
            anchorMs={historyAnchorMs}
            persistenceState={vm.historyState}
            rows={vm.historyRows}
            total={vm.historyTotal}
            substringBleed={vm.historySubstringBleed}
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
              const preservedExact =
                next.srcIp === historyFilters.srcIp && historyExact.exactSrcIp ? "src"
                : next.dstIp === historyFilters.dstIp && historyExact.exactDstIp ? "dst"
                : null;
              setHistoryFilters(
                next,
                next.range === historyFilters.range ? historyAnchorMs : Date.now(),
                preservedExact,
              );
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
            renderBar={renderBar}
            warning={warning}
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
            renderBar={renderBar}
            warning={warning}
            stats={vm.ifaceStats}
            ifaces={vm.ifaces}
            isLoading={vm.ifaceLoading}
            isUnavailable={vm.ifaceUnavailable}
            isError={vm.ifaceError}
          />
        )}
      </WorkspaceFrame>

      {selectedDevice ? (
        <Suspense fallback={null}>
          <DeviceDetailDrawer device={selectedDevice} capture={vm.capture}
            backLabel={t("connections.detail.backToConnection")} onClose={() => setSelectedDevice(null)} />
        </Suspense>
      ) : <ConnectionDetailModal
        item={resolvedDetail.item}
        sourceDevice={resolvedDetail.item ? matchedDevice(resolvedDetail.item.srcIp) : undefined}
        destinationDevice={resolvedDetail.item ? matchedDevice(resolvedDetail.item.dstIp) : undefined}
        onInspectDevice={setSelectedDevice}
        endedFromLive={resolvedDetail.endedFromLive}
        onClose={() => setSelectedRef(null)}
        onFilterBySource={(srcIp) => handleFilterConnectionsByIp(srcIp, "source")}
        onInspectDeviceTraffic={handleInspectDeviceTraffic}
      />}
    </section>
  );
}
