import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronRight, Laptop, Plus, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import { DataToolbar } from "@/components/ui/data-view/data-toolbar";
import { DataView } from "@/components/ui/data-view/data-view";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { LiveLock } from "@/components/ui/data-view/live-lock";
import { LoadMoreBar } from "@/components/ui/data-view/pager";
import { QuerySearch } from "@/components/ui/data-view/search-field";
import { DataTable, type DataTableColumn } from "@/components/ui/data-view/table";
import { ViewPresets } from "@/components/ui/data-view/view-presets";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { PageStateCard } from "@/components/ui/page-state";
import type { EmptyRecoveryHint } from "@/lib/domain/collection";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import {
  DeviceIdentityCell,
  DeviceIpv4Cell,
  DeviceLastActiveCell,
  DeviceRateCell,
} from "./DeviceCells";
import { DeviceMobileRow } from "./DeviceMobileRow";
import { DeviceModal } from "./DeviceModal";
import { PresenceRibbon } from "./PresenceRibbon";
import { buildDeviceRows, type DeviceRowView } from "./devices-model";
import { findDeepLinkedDevice } from "./devices-query-model";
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

  const query = useDevicesQuery({ paused: modal.open });
  const data = query.data;

  useEffect(() => {
    if (query.dataUpdatedAt > 0) setNowMs(Date.now());
  }, [query.dataUpdatedAt]);

  const rows = useMemo(
    () => (data ? buildDeviceRows(data.devices, data.trafficAvailable, nowMs) : []),
    [data, nowMs],
  );
  const tags = useMemo(() => data?.tags ?? [], [data?.tags]);
  const networks = useMemo(() => data?.networks ?? [], [data?.networks]);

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
        label: t("devices.columns.ipv4"),
        sortKey: "ipv4",
        priority: 0,
        renderCell: (row) => <DeviceIpv4Cell row={row} />,
      },
      {
        id: "iface",
        label: t("devices.columns.iface"),
        sortKey: "iface",
        priority: 1,
        renderCell: (row) =>
          row.interfaceLabel ? (
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-xs font-medium text-ink">{row.interfaceLabel}</span>
              {row.lanName && row.ifaceName && row.lanName !== row.ifaceName ? (
                <span className="truncate font-mono text-[0.6875rem] text-hint">{row.ifaceName}</span>
              ) : null}
            </div>
          ) : (
            <span className="text-xs text-hint">{t("devices.facets.unassignedIface")}</span>
          ),
      },
      {
        id: "rate",
        label: t("devices.columns.rate"),
        align: "right",
        sortKey: "rate",
        priority: 0,
        renderCell: (row) => <DeviceRateCell row={row} />,
      },
      {
        id: "presence",
        label: t("devices.columns.presence"),
        sortKey: "presence",
        priority: 2,
        widthClass: "w-[9.5rem]",
        renderCell: (row) => <PresenceRibbon presence={row.presence} variant="compact" />,
      },
      {
        id: "lastActive",
        label: t("devices.columns.lastActive"),
        align: "right",
        sortKey: "lastActive",
        priority: 1,
        renderCell: (row) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <DeviceLastActiveCell row={row} nowMs={nowMs} />
            <button
              type="button"
              aria-label={row.primaryName}
              onClick={(event) => {
                event.stopPropagation();
                openDeviceModal(row, false);
              }}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <ChevronRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        ),
      },
    ],
    [t, nowMs, openDeviceModal, handleQuickName],
  );

  const onlineCount = useMemo(() => rows.filter((row) => row.online).length, [rows]);
  const staticCount = useMemo(() => rows.filter((row) => row.hasStaticIp).length, [rows]);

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

  const liveLockTooltip =
    collection.liveLock.isFrozen && collection.liveLock.pendingReorderCount > 0
      ? t("collection.liveLockTipPending", { count: collection.liveLock.pendingReorderCount })
      : collection.liveLock.isFrozen
        ? t("collection.liveLockTipFrozen")
        : t("collection.liveLockTipLive");

  const canCollapsePager =
    collection.totalMatchedCount > DEVICES_INITIAL_PAGE_SIZE
    && collection.visibleCount > DEVICES_INITIAL_PAGE_SIZE;

  const hasVisibleRows = collection.visibleItems.length > 0;
  const isFilteredEmpty = !hasVisibleRows && collection.totalUnfilteredCount > 0;

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
      <DataView
        dataSlot="devices-workbench"
        header={
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Laptop className="size-4 shrink-0 text-muted" strokeWidth={1.7} aria-hidden="true" />
              <h2 className="text-sm font-semibold tracking-tight text-ink">
                {t("devices.title")}
              </h2>
              <Badge variant="neutral">
                {t("devices.onlineCountBadge", { online: onlineCount, total: rows.length })}
              </Badge>
              <GuideHoverCard
                topic="deviceIpSource"
                facts={[
                  { label: t("devices.presets.online"), value: `${onlineCount} / ${rows.length}` },
                  { label: t("devices.presets.static"), value: staticCount },
                ]}
              />
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <LiveLock
                isFrozen={collection.liveLock.isFrozen}
                manualPaused={collection.liveLock.manualPaused}
                pendingReorderCount={collection.liveLock.pendingReorderCount}
                liveLabel={t("collection.live")}
                frozenLabel={t("collection.frozen")}
                pendingLabel={t("collection.pendingUpdates", {
                  count: collection.liveLock.pendingReorderCount,
                })}
                tooltip={liveLockTooltip}
                onToggleManual={collection.liveLock.toggleManualLock}
                onApplyOrder={collection.liveLock.applyPendingOrder}
              />
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-action="refresh-devices"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                <RefreshCw
                  className={cn("size-3.5", query.isFetching && "motion-safe:animate-spin")}
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{t("devices.refresh")}</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="xs"
                data-action="add-device"
                onClick={() => setModal({ open: true, mode: "create" })}
              >
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("devices.addDevice")}</span>
              </Button>
            </div>
          </>
        }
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
            onTableHoverChange={handleTableHoverChange}
            onFocusLockChange={handleFocusLockChange}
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
