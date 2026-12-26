import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import { DataToolbar } from "@/components/ui/data-view/data-toolbar";
import { DataView } from "@/components/ui/data-view/data-view";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { LoadMoreBar } from "@/components/ui/data-view/pager";
import { QuerySearch } from "@/components/ui/data-view/search-field";
import { DataTable, type DataTableColumn } from "@/components/ui/data-view/table";
import { ViewPresets } from "@/components/ui/data-view/view-presets";
import { PageStateCard } from "@/components/ui/page-state";
import type { EmptyRecoveryHint } from "@/lib/domain/collection";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import {
  DeviceActivityTrailCell,
  DeviceIdentityCell,
  DeviceNetworkCell,
  DeviceRateCell,
} from "./DeviceCells";
import { DeviceMobileRow } from "./DeviceMobileRow";
import { DeviceModal } from "./DeviceModal";
import { DevicesStage } from "./DevicesStage";
import { buildDeviceRows, type DeviceRowView } from "./devices-model";
import { findDeepLinkedDevice } from "./devices-query-model";
import { buildSubnetSwimlanes, summarizeDevicesStage } from "./devices-stage-model";
import { DEVICES_INITIAL_PAGE_SIZE, useDevicesCollection } from "./useDevicesCollection";
import { useDevicesQuery } from "./useDevicesQuery";

type ModalState =
  | { open: false }
  | { open: true; mode: "create" }
  | { open: true; mode: "inspect"; deviceId: string; autoFocusName: boolean; openedFromUrl: boolean };

export function DevicesWorkbench() {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [searchParams, setSearchParams] = useSearchParams();
  const [modal, setModal] = useState<ModalState>({ open: false });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [stageHoveredId, setStageHoveredId] = useState<string | null>(null);
  const [tableHoveredId, setTableHoveredId] = useState<string | null>(null);

  const query = useDevicesQuery({ paused: modal.open });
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

  const unassignedIfaceLabel = t("devices.facets.unassignedIface");
  const subnetLanes = useMemo(
    () => buildSubnetSwimlanes(rows, networks, trafficAvailable, unassignedIfaceLabel),
    [rows, networks, trafficAvailable, unassignedIfaceLabel],
  );
  const stageSummary = useMemo(
    () => summarizeDevicesStage(rows, subnetLanes, trafficAvailable),
    [rows, subnetLanes, trafficAvailable],
  );

  const { collection, getRowId, presetItems, sortOptions, suggestionGroups } =
    useDevicesCollection(rows, tags);

  const { setAutoLock } = collection.liveLock;
  useEffect(() => {
    setAutoLock("modal", modal.open);
  }, [modal.open, setAutoLock]);

  // Support `?device=<id|mac|ip>` deep links and close URL-opened modal cleanly on browser Back.
  const deviceParam = searchParams.get("device")?.trim() || null;
  const handledDeepLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deviceParam) {
      handledDeepLinkRef.current = null;
      setModal((prev) =>
        prev.open && prev.mode === "inspect" && prev.openedFromUrl ? { open: false } : prev,
      );
      return;
    }
    if (handledDeepLinkRef.current === deviceParam || rows.length === 0) return;
    const target = findDeepLinkedDevice(rows, deviceParam);
    if (target) {
      handledDeepLinkRef.current = deviceParam;
      setModal({
        open: true,
        mode: "inspect",
        deviceId: target.id,
        autoFocusName: false,
        openedFromUrl: true,
      });
    }
  }, [deviceParam, rows]);

  const handleModalOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) return;
      setModal({ open: false });
      if (searchParams.has("device")) {
        const next = new URLSearchParams(searchParams);
        next.delete("device");
        setSearchParams(next, { replace: true });
      }
    },
    [searchParams, setSearchParams],
  );

  const openDeviceModal = useCallback((row: DeviceRowView, autoFocusName = false) => {
    setModal({ open: true, mode: "inspect", deviceId: row.id, autoFocusName, openedFromUrl: false });
  }, []);

  const handleQuickName = useCallback((row: DeviceRowView) => {
    setModal({ open: true, mode: "inspect", deviceId: row.id, autoFocusName: true, openedFromUrl: false });
  }, []);

  const handleSearchFocusChange = useCallback(
    (focused: boolean) => setAutoLock("search", focused),
    [setAutoLock],
  );
  const handlePopoverOpenChange = useCallback(
    (open: boolean) => setAutoLock("popover", open),
    [setAutoLock],
  );
  const handleTableHoverChange = useCallback(
    (hovered: boolean) => setAutoLock("hover", hovered),
    [setAutoLock],
  );
  const handleFocusLockChange = useCallback(
    (focused: boolean) => setAutoLock("focus", focused),
    [setAutoLock],
  );
  const handleChipHoverChange = useCallback(
    (deviceId: string | null) => {
      setStageHoveredId(deviceId);
      setAutoLock("stage-hover", deviceId !== null);
    },
    [setAutoLock],
  );
  const handleRowHoverChange = useCallback((row: DeviceRowView | null) => {
    setTableHoveredId(row?.id ?? null);
  }, []);

  const selectedIfaceKeys = useMemo(
    () => collection.selectedFacets.iface ?? [],
    [collection.selectedFacets.iface],
  );
  const { clearFacet, setFacetValues } = collection;
  const handleToggleSubnet = useCallback(
    (subnetKey: string) => {
      if (selectedIfaceKeys.length === 1 && selectedIfaceKeys[0] === subnetKey) {
        clearFacet("iface");
      } else {
        setFacetValues("iface", [subnetKey]);
      }
    },
    [selectedIfaceKeys, clearFacet, setFacetValues],
  );

  const hasNonIfaceFilter = useMemo(
    () => collection.activeConditions.some((cond) => !(cond.kind === "facet" && cond.key === "iface")),
    [collection.activeConditions],
  );
  const matchedDeviceIds = useMemo(
    () => new Set(collection.allMatchedItems.map((item) => item.id)),
    [collection.allMatchedItems],
  );

  // Shared-scale denominator for table rate bars (keeps scale coherent across visible rows).
  const tableMaxRateBps = useMemo(() => {
    let max = 0;
    for (const item of collection.allMatchedItems) {
      if (item.totalBps !== null && item.totalBps > max) max = item.totalBps;
    }
    return max > 0 ? max : stageSummary.maxDeviceRateBps;
  }, [collection.allMatchedItems, stageSummary.maxDeviceRateBps]);

  const columns = useMemo<DataTableColumn<DeviceRowView>[]>(
    () => [
      {
        id: "device",
        label: t("devices.columns.device"),
        sortKey: "device",
        priority: 0,
        renderCell: (row) => (
          <DeviceIdentityCell
            row={row}
            onOpen={(target) => openDeviceModal(target, false)}
            onQuickName={handleQuickName}
          />
        ),
      },
      {
        id: "ipv4",
        label: t("devices.columns.network"),
        sortKey: "ipv4",
        priority: 0,
        widthClass: "w-[15rem] @min-[60rem]/dataview:w-[17rem] @min-[76rem]/dataview:w-[21rem]",
        renderCell: (row) => <DeviceNetworkCell row={row} nowMs={nowMs} />,
      },
      {
        id: "rate",
        label: t("devices.columns.activity"),
        align: "right",
        sortKey: "rate",
        priority: 0,
        widthClass: "w-[12rem] @min-[60rem]/dataview:w-[14rem] @min-[76rem]/dataview:w-[17.5rem]",
        renderCell: (row) => <DeviceRateCell row={row} maxDeviceRateBps={tableMaxRateBps} />,
      },
      {
        id: "presence",
        label: t("devices.columns.trail"),
        align: "right",
        sortKey: "lastActive",
        priority: 2,
        widthClass: "w-[15rem] @min-[76rem]/dataview:w-[18.5rem]",
        renderCell: (row) => (
          <DeviceActivityTrailCell
            row={row}
            nowMs={nowMs}
            onOpen={(target) => openDeviceModal(target, false)}
          />
        ),
      },
    ],
    [t, nowMs, tableMaxRateBps, openDeviceModal, handleQuickName],
  );

  const activeModalRow = useMemo(() => {
    if (!modal.open || modal.mode !== "inspect") return null;
    return rows.find((row) => row.id === modal.deviceId) ?? null;
  }, [modal, rows]);

  useEffect(() => {
    if (modal.open && modal.mode === "inspect" && data && !activeModalRow) {
      setModal({ open: false });
    }
  }, [modal, data, activeModalRow]);

  const formatRecoveryLabel = useCallback(
    (hint: EmptyRecoveryHint) => {
      const condLabel = hint.condition.valueLabel
        ? `${hint.condition.label}: ${hint.condition.valueLabel}`
        : hint.condition.label;
      return t("collection.recoverRemove", { label: condLabel, count: hint.recoveredCount });
    },
    [t],
  );

  if (query.isPending && !data) {
    return <PageStateCard kind="loading" description={t("devices.loading")} />;
  }

  if (query.isError && !data) {
    return (
      <PageStateCard
        kind="error"
        title={t("devices.errorTitle")}
        description={t("devices.errorDesc")}
        retryLabel={t("common.retry")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const canCollapsePager =
    collection.totalMatchedCount > DEVICES_INITIAL_PAGE_SIZE
    && collection.visibleCount > DEVICES_INITIAL_PAGE_SIZE;

  const hasVisibleRows = collection.visibleItems.length > 0;
  const isFilteredEmpty = !hasVisibleRows && collection.totalUnfilteredCount > 0;

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
      <section
        data-slot="devices-workbench"
        className="rounded-card border border-hairline bg-surface shadow-card"
      >
        <DevicesStage
          summary={stageSummary}
          lanes={subnetLanes}
          selectedIfaceKeys={selectedIfaceKeys}
          hasNonIfaceFilter={hasNonIfaceFilter}
          matchedDeviceIds={matchedDeviceIds}
          highlightedDeviceId={tableHoveredId}
          nowMs={nowMs}
          isFetching={query.isFetching}
          liveLock={collection.liveLock}
          onToggleSubnet={handleToggleSubnet}
          onSelectDevice={(row) => openDeviceModal(row, false)}
          onChipHoverChange={handleChipHoverChange}
          onRefresh={() => void query.refetch()}
          onAddDevice={() => setModal({ open: true, mode: "create" })}
        />

        <DataView
          variant="embedded"
          dataSlot="devices-directory"
          toolbar={
            <div className="space-y-2.5">
              <ViewPresets
                items={presetItems}
                value={collection.effectivePreset}
                onChange={collection.setPreset}
                ariaLabel={t("devices.presetsLabel")}
              />
              <DataToolbar
                search={
                  <QuerySearch
                    value={collection.rawQuery}
                    onChange={collection.setQuery}
                    placeholder={t("devices.searchPlaceholder")}
                    clearLabel={t("collection.searchClear")}
                    suggestionsLabel={t("collection.suggestionsLabel")}
                    suggestions={suggestionGroups}
                    onSelectToken={collection.upsertToken}
                    onFocusChange={handleSearchFocusChange}
                  />
                }
                facets={collection.computedFacets}
                onToggleFacet={collection.toggleFacetValue}
                onClearFacet={collection.clearFacet}
                onClearAllFacets={collection.clearAllFacets}
                onPopoverOpenChange={handlePopoverOpenChange}
                sort={collection.sort}
                sortOptions={sortOptions}
                onToggleSort={collection.toggleSort}
                labels={{
                  facetSearchPlaceholder: t("collection.facetSearch"),
                  facetClear: t("collection.facetClear"),
                  facetEmpty: t("collection.facetEmpty"),
                  mobileFilterButton: t("collection.filterAndSort"),
                  mobileDrawerTitle: t("collection.mobileDrawerTitle"),
                  mobileDrawerClose: t("collection.mobileDrawerClose"),
                  mobileSortTitle: t("collection.mobileSortTitle"),
                  mobileClearAll: t("collection.mobileClearAll"),
                  mobileDone: t("collection.mobileDone"),
                }}
              />
            </div>
          }
          activeFilters={
            <ActiveFilterBar
              conditions={collection.activeConditions}
              resultSummary={t("collection.resultCount", { count: collection.totalMatchedCount })}
              clearAllLabel={t("collection.clearAll")}
              removeLabel={(label) => t("collection.removeCondition", { label })}
              onRemove={collection.removeCondition}
              onClearAll={collection.clearAllFilters}
            />
          }
          footer={
            hasVisibleRows ? (
              <LoadMoreBar
                summary={t("collection.showingSummary", {
                  shown: collection.visibleItems.length,
                  total: collection.totalMatchedCount,
                })}
                remainingCount={collection.remainingCount}
                canCollapse={canCollapsePager}
                loadMoreLabel={t("devices.pager.showMore", {
                  next: collection.nextBatchCount,
                  total: collection.totalMatchedCount,
                })}
                collapseLabel={t("devices.pager.showLess")}
                onLoadMore={collection.loadMore}
                onCollapse={collection.resetPagination}
              />
            ) : null
          }
        >
          {!hasVisibleRows ? (
            <EmptyResult
              kind={isFilteredEmpty ? "filtered" : "empty"}
              title={t(isFilteredEmpty ? "collection.emptyFilteredTitle" : "devices.empty.title")}
              description={t(isFilteredEmpty ? "collection.emptyFilteredDesc" : "devices.empty.desc")}
              recoveryHints={collection.recoveryHints}
              formatRecoveryLabel={formatRecoveryLabel}
              clearAllLabel={t("collection.clearAllFilters")}
              onRemoveCondition={collection.removeCondition}
              onClearAll={isFilteredEmpty ? collection.clearAllFilters : undefined}
            />
          ) : isDesktop ? (
            <DataTable
              columns={columns}
              rows={collection.visibleItems}
              getRowId={getRowId}
              sort={collection.sort}
              onToggleSort={collection.toggleSort}
              onRowActivate={(row) => openDeviceModal(row, false)}
              onRowClick={(row) => openDeviceModal(row, false)}
              onRowHoverChange={handleRowHoverChange}
              onTableHoverChange={handleTableHoverChange}
              onFocusLockChange={handleFocusLockChange}
              highlightedRowId={stageHoveredId}
            />
          ) : (
            <DataList
              rows={collection.visibleItems}
              getRowId={getRowId}
              renderItem={(row) => (
                <DeviceMobileRow
                  row={row}
                  nowMs={nowMs}
                  onOpen={(target) => openDeviceModal(target, false)}
                />
              )}
            />
          )}
        </DataView>
      </section>

      <DeviceModal
        open={modal.open}
        mode={modal.open ? modal.mode : "inspect"}
        row={activeModalRow}
        autoFocusName={modal.open && modal.mode === "inspect" ? modal.autoFocusName : false}
        networks={networks}
        tags={tags}
        nowMs={nowMs}
        onOpenChange={handleModalOpenChange}
        onReload={async () => {
          await query.refetch();
        }}
      />
    </div>
  );
}
