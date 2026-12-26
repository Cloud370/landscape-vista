import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Activity, ArrowDown, Plus, RefreshCw } from "lucide-react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { LiveLock } from "@/components/ui/data-view/live-lock";
import { LoadMoreBar } from "@/components/ui/data-view/pager";
import { QuerySearch } from "@/components/ui/data-view/search-field";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker } from "@/components/ui/scope-picker";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatCompactBitRate } from "@/lib/utils";
import { DeviceFilters } from "./DeviceFilters";
import { DeviceModal } from "./DeviceModal";
import { DevicesLedger } from "./DevicesLedger";
import { DevicesStage, subnetStatus } from "./DevicesStage";
import { buildDeviceRows, type DeviceRowView } from "./devices-model";
import { findDeepLinkedDevice } from "./devices-query-model";
import { buildSubnetSwimlanes, summarizeDevicesStage } from "./devices-stage-model";
import { DEVICES_INITIAL_PAGE_SIZE, useDevicesCollection } from "./useDevicesCollection";
import { useDevicesQuery } from "./useDevicesQuery";

type LocalModal = { mode: "create" } | { mode: "inspect"; rowId: string; rename: boolean };

const primaryViews = new Set(["all", "online", "static", "guest"]);
const allSubnets = "all-subnets";
const multipleSubnets = "multiple-subnets";

export function DevicesWorkbench() {
  const { t } = useTranslation();
  const desktop = useMediaQuery("(min-width: 768px)");
  const [searchParams, setSearchParams] = useSearchParams();
  const [modal, setModal] = useState<LocalModal | null>(null);
  const [linkedModalOpen, setLinkedModalOpen] = useState(false);
  const [pulseOpen, setPulseOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pulseId = useId();
  const deviceParam = searchParams.get("device")?.trim();

  const query = useDevicesQuery({ paused: Boolean(modal || linkedModalOpen) });
  const data = query.data;

  useEffect(() => {
    if (query.dataUpdatedAt > 0) setNowMs(Date.now());
  }, [query.dataUpdatedAt]);

  const trafficAvailable = data?.trafficAvailable ?? false;
  const rows = useMemo(
    () => (data ? buildDeviceRows(data.devices, data.trafficAvailable, nowMs) : []),
    [data, nowMs],
  );
  const tags = useMemo(() => data?.tags ?? [], [data?.tags]);
  const networks = useMemo(() => data?.networks ?? [], [data?.networks]);
  const unassigned = t("devices.facets.unassignedIface");
  const lanes = useMemo(
    () => buildSubnetSwimlanes(rows, networks, trafficAvailable, unassigned),
    [rows, networks, trafficAvailable, unassigned],
  );
  const summary = useMemo(() => summarizeDevicesStage(rows, trafficAvailable), [rows, trafficAvailable]);
  const controls = useDevicesCollection(rows, tags, lanes);
  const { collection, presets, suggestionGroups } = controls;
  const liveLock = collection.liveLock;
  const { setAutoLock } = liveLock;

  // Resolve from the complete inventory, regardless of the current view, search, or pagination.
  const activeRow = modal?.mode === "inspect"
    ? rows.find((row) => row.id === modal.rowId) ?? null
    : !modal && deviceParam ? findDeepLinkedDevice(rows, deviceParam) : null;
  const modalOpen = modal?.mode === "create" || activeRow !== null;

  useEffect(() => {
    setLinkedModalOpen(!modal && activeRow !== null);
  }, [modal, activeRow]);

  useEffect(() => {
    setAutoLock("modal", modalOpen);
  }, [modalOpen, setAutoLock]);

  const closeModal = useCallback((open: boolean) => {
    if (open) return;
    setModal(null);
    setLinkedModalOpen(false);
    if (searchParams.has("device")) {
      const next = new URLSearchParams(searchParams);
      next.delete("device");
      setSearchParams(next, { replace: true, preventScrollReset: true });
    }
  }, [searchParams, setSearchParams]);

  const openDevice = useCallback((row: DeviceRowView) => setModal({ mode: "inspect", rowId: row.id, rename: false }), []);
  const renameDevice = useCallback((row: DeviceRowView) => setModal({ mode: "inspect", rowId: row.id, rename: true }), []);
  const selectedKeys = collection.selectedFacets.iface ?? [];
  const scope = selectedKeys.length > 1 ? multipleSubnets : selectedKeys[0] ?? allSubnets;
  const setScope = (key: string) => {
    if (key === allSubnets) collection.clearFacet("iface");
    else if (key !== multipleSubnets) collection.setFacetValues("iface", [key]);
  };
  const scopes = lanes.map((lane) => ({
    value: lane.key,
    label: lane.name,
    count: `${lane.onlineCount}/${lane.totalCount}`,
    statusTone: subnetStatus(lane),
    searchText: lane.ifaceName ?? undefined,
    badge: lane.ifaceName !== lane.name ? lane.ifaceName ?? undefined : undefined,
  }));
  const unknownScopes = selectedKeys.filter((key) => !lanes.some((lane) => lane.key === key));
  const scopeOptions = [
    ...(scope === multipleSubnets ? [{ value: multipleSubnets, label: t("devices.scope.multiple", { count: selectedKeys.length }), disabled: true }] : []),
    ...scopes,
    ...unknownScopes.map((key) => ({ value: key, label: key })),
  ];
  const maxRate = collection.allMatchedItems.reduce((max, row) => Math.max(max, row.totalBps ?? 0), 0);
  const isFiltered = collection.activeConditions.length > 0;
  const download = formatCompactBitRate(summary.totalDownloadBps);
  const orderTip = liveLock.pendingReorderCount > 0 && liveLock.isFrozen
    ? t("devices.liveLock.tipPending", { count: liveLock.pendingReorderCount })
    : t(liveLock.isFrozen ? "devices.liveLock.tipLocked" : "devices.liveLock.tipLive");

  if (!data && (query.isPending || query.isError)) {
    return (
      <WorkspaceFrame>
        <LedgerFrame label={t("devices.presetsLabel")} state={{
          kind: query.isError ? "error" : "loading",
          message: t(query.isError ? "devices.errorTitle" : "devices.loading"),
          action: query.isError ? (
            <Button size="sm" type="button" onClick={() => void query.refetch()}>{t("common.retry")}</Button>
          ) : undefined,
        }} />
      </WorkspaceFrame>
    );
  }

  return (
    <section data-slot="devices-workbench" className="min-w-0 bg-surface">
      <WorkspaceFrame bar={
        <WorkbenchBar
          views={<WorkbenchViewTabs label={t("devices.presetsLabel")} value={collection.effectivePreset ?? "all"}
            items={presets.filter((preset) => primaryViews.has(preset.id)).map((preset) => ({
              value: preset.id, label: preset.id === "static" ? t("devices.presets.staticShort") : preset.label,
            }))}
            onChange={collection.setPreset} />}
          scope={
            <div className="flex min-w-0 max-w-full @min-[44rem]/workbench-bar:w-28">
              <ScopePicker label={t("devices.scope.label")} value={scope} onChange={setScope}
                options={scopeOptions}
                all={{ value: allSubnets, label: t("devices.scope.all") }} />
            </div>
          }
          search={
            <div className="flex min-w-0 items-center gap-1">
              <QuerySearch value={collection.rawQuery} onChange={collection.setQuery}
                placeholder={t("devices.searchPlaceholder")} clearLabel={t("collection.searchClear")}
                suggestionsLabel={t("collection.suggestionsLabel")} suggestions={suggestionGroups}
                onSelectToken={collection.upsertToken} onFocusChange={(focused) => setAutoLock("search", focused)}
                className="w-full sm:w-full sm:flex-1 lg:w-full @min-[44rem]/workbench-bar:@max-[52rem]/workbench-bar:[&_kbd]:hidden" />
              <DeviceFilters {...controls} />
            </div>
          }
          meta={
            <Tooltip content={t(summary.measuredOnlineCount ? "devices.stage.rateCoverageTooltip"
              : trafficAvailable ? "devices.stage.noRateSamples" : "devices.stage.rateUnavailableTooltip",
              { measured: summary.measuredOnlineCount, online: summary.onlineCount })}>
              <span className="hidden w-28 items-center gap-1.5 @min-[57rem]/workbench-bar:inline-flex">
                <span aria-label={t("devices.onlineCountBadge", { online: summary.onlineCount, total: rows.length })} className="truncate">
                  {summary.onlineCount}/{rows.length}
                </span>
                <span className="ml-auto inline-flex shrink-0 items-center gap-0.5">
                  <ArrowDown className="size-3 text-download" aria-hidden="true" />
                  <span>{download.value} {download.unit}</span>
                </span>
              </span>
            </Tooltip>
          }
          liveLock={<LiveLock isFrozen={liveLock.isFrozen} manualPaused={liveLock.manualPaused}
            pendingReorderCount={liveLock.pendingReorderCount} liveLabel={t("devices.liveLock.live")}
            frozenLabel={t("devices.liveLock.locked")}
            pendingLabel={(displayCount) => t("devices.liveLock.pending", { displayCount })}
            tooltip={orderTip} onToggleManual={liveLock.toggleManualLock} onApplyOrder={liveLock.applyPendingOrder} />}
          actions={
            <>
              <Tooltip content={t("devices.stage.colSubnetPulse")}>
                <Button type="button" size="icon-sm" variant={pulseOpen ? "subtle" : "ghost"}
                  data-action="toggle-subnet-pulse" aria-label={t("devices.stage.colSubnetPulse")}
                  aria-expanded={pulseOpen} aria-controls={pulseOpen ? pulseId : undefined}
                  onClick={() => setPulseOpen(!pulseOpen)}>
                  <Activity className="size-4" aria-hidden="true" />
                </Button>
              </Tooltip>
              <Tooltip content={t("devices.refresh")}>
                <Button type="button" size="icon-sm" variant="ghost" data-action="refresh-devices"
                  aria-label={t("devices.refresh")} disabled={query.isFetching} onClick={() => void query.refetch()}>
                  <RefreshCw className={cn("size-3.5", query.isFetching && "motion-safe:animate-spin")} aria-hidden="true" />
                </Button>
              </Tooltip>
              <Button type="button" size="sm" variant="primary" data-action="add-device"
                aria-label={t("devices.addDevice")} onClick={() => setModal({ mode: "create" })}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span className="hidden @min-[22rem]/workbench-bar:inline @min-[44rem]/workbench-bar:hidden @min-[52rem]/workbench-bar:inline">
                  {t("devices.addDevice")}
                </span>
              </Button>
            </>
          }
        />
      }>
        {pulseOpen && <DevicesStage id={pulseId} lanes={lanes} selectedKeys={selectedKeys}
          trafficAvailable={trafficAvailable} onToggleSubnet={(key) => setScope(scope === key ? allSubnets : key)} />}
        <ActiveFilterBar
          conditions={collection.activeConditions.filter((condition) =>
            !(condition.kind === "preset" && primaryViews.has(condition.value ?? ""))
            && !(condition.kind === "facet" && condition.key === "iface" && selectedKeys.length === 1))}
          resultSummary={t("collection.resultCount", { count: collection.totalMatchedCount })}
          clearAllLabel={t("collection.clearAll")}
          removeLabel={(label) => t("collection.removeCondition", { label })}
          onRemove={collection.removeCondition}
          onClearAll={collection.clearAllFilters}
        />
        {collection.visibleItems.length > 0 ? (
          <>
            <DevicesLedger rows={collection.visibleItems} nowMs={nowMs} maxRateBps={maxRate}
              desktop={desktop} sort={collection.sort} onSort={collection.toggleSort}
              onOpen={openDevice} onRename={renameDevice} onLock={setAutoLock} />
            <LoadMoreBar summary={t("collection.showingSummary", {
              shown: collection.visibleCount, total: collection.totalMatchedCount,
            })}
              remainingCount={collection.remainingCount}
              canCollapse={collection.visibleCount > DEVICES_INITIAL_PAGE_SIZE}
              loadMoreLabel={t("devices.pager.showMore", { next: collection.nextBatchCount, total: collection.totalMatchedCount })}
              collapseLabel={t("devices.pager.showLess")}
              onLoadMore={collection.loadMore} onCollapse={collection.resetPagination} />
          </>
        ) : (
          <LedgerFrame label={t("devices.presetsLabel")}>
            <EmptyResult kind={isFiltered ? "filtered" : "empty"}
              title={t(isFiltered ? "collection.emptyFilteredTitle" : "devices.empty.title")}
              description={t(isFiltered ? "collection.emptyFilteredDesc" : "devices.empty.desc")}
              recoveryHints={collection.recoveryHints}
              formatRecoveryLabel={(hint) => t("collection.recoverRemove", {
                label: [hint.condition.label, hint.condition.valueLabel].filter(Boolean).join(": "),
                count: hint.recoveredCount,
              })}
              clearAllLabel={t("collection.clearAllFilters")}
              onRemoveCondition={collection.removeCondition}
              onClearAll={isFiltered ? collection.clearAllFilters : undefined} />
          </LedgerFrame>
        )}
        <DeviceModal open={modalOpen} mode={modal?.mode ?? "inspect"} row={activeRow}
          autoFocusName={modal?.mode === "inspect" && modal.rename}
          networks={networks} tags={tags} nowMs={nowMs} onOpenChange={closeModal}
          onReload={async () => { await query.refetch({ throwOnError: true }); }} />
      </WorkspaceFrame>
    </section>
  );
}
