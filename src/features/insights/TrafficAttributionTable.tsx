import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Compass, CornerDownRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import type { ToolbarSortOption } from "@/components/ui/data-view/data-toolbar";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { LiveLock } from "@/components/ui/data-view/live-lock";
import { LoadMoreBar } from "@/components/ui/data-view/pager";
import { QuerySearch, type QuerySuggestionGroup } from "@/components/ui/data-view/search-field";
import {
  DataTable,
  type DataTableColumn,
  type DataTableGroup,
} from "@/components/ui/data-view/table";
import { ViewPresets, type ViewPresetItem } from "@/components/ui/data-view/view-presets";
import { ScopePicker } from "@/components/ui/scope-picker";
import { formatFlowLabel } from "@/features/overview/useOverviewMotion";
import type { FocusTarget, WatershedFilter } from "@/features/overview/WatershedFlow";
import {
  matchesCollectionQuery,
  matchesFacetSelection,
  matchesIp,
  matchesText,
  parseQuery,
  stripActiveTokenDraft,
  type ActiveCondition,
  type EmptyRecoveryHint,
  type FacetSpec,
  type ParsedQuery,
  type SortDirection,
  type SortSpec,
} from "@/lib/domain/collection";
import { flowColorForId } from "@/lib/domain/flow-colors";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import type { TrafficAttributionRow } from "@/lib/domain/traffic-flow";
import type {
  TrafficDirection,
  TrafficSourceKind,
  TrafficUnitMode,
  WatershedModel,
} from "@/lib/domain/watershed";
import { useLiveOrderFreeze } from "@/lib/hooks/collection-live-lock";
import {
  useCollectionView,
  type CollectionPreset,
  type ExternalCollectionFilter,
} from "@/lib/hooks/useCollectionView";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatBytesInline, formatNumber } from "@/lib/utils";
import { InsightsFilters } from "./InsightsFilters";
import { InsightsLedger } from "./InsightsLedger";
import { projectTrafficDiagram } from "./traffic-diagram-model";
import {
  formatShareText,
  MetricCell,
  ShareCell,
  TrafficDeviceIdentity,
  TrafficExpandButton,
  TrafficFlowExitCell,
  TrafficGroupFlowSummary,
} from "./TrafficAttributionCells";
import {
  buildAttributionCatalog,
  buildTrafficSuggestionGroups,
  createTrafficComparators,
  getTrafficHysteresisMetric,
  partitionHistoryLongTail,
  projectAttributionGroup,
  resolveActiveSubRowFocus,
  resolveReadableFlowToken,
  rowMatchesExitNeedle,
  rowMatchesFlowNeedle,
  type DeviceAttributionGroup,
  type SubRowFocusRef,
} from "./traffic-attribution-model";

const INITIAL_PAGE_SIZE = 15;
const MORE_BATCH_SIZE = 20;
const SOURCE_KEYS: readonly TrafficSourceKind[] = ["lan", "router", "external", "unidentified"];
const TOKEN_KEYS = ["flow", "exit", "source", "ip"] as const;
const TOKEN_KEY_SET: ReadonlySet<string> = new Set(TOKEN_KEYS);
const EXTERNAL_URL_TOKENS = ["ip", "flow"] as const;
const DEFAULT_SORT: SortSpec = { key: "share", dir: "desc" };
const SILENT_SORT: SortSpec = { key: "connections", dir: "desc" };
const DEFAULT_SORT_DIR: Readonly<Record<string, SortDirection>> = {
  device: "asc",
  download: "desc",
  upload: "desc",
  share: "desc",
  total: "desc",
  connections: "desc",
};

interface TrafficAttributionTableProps {
  renderBar: (controls: { scope: ReactNode; search: ReactNode; liveLock: ReactNode }) => ReactNode;
  renderStage: (filteredModel: WatershedModel | null, focus: FocusTarget | null) => ReactNode;
  diagramModel: WatershedModel;
  onToggleLivePause: () => void;
  livePaused: boolean;
  rows: readonly TrafficAttributionRow[];
  unitMode: TrafficUnitMode;
  direction: TrafficDirection;
  isLiveMode: boolean;
  capture: boolean;
  selectedFilter: WatershedFilter | null;
  collapsedDeviceIds: ReadonlySet<string>;
  collapsedRouteIds: ReadonlySet<string>;
  onClearFilter: () => void;
  onChangeFilter: (filter: WatershedFilter | null) => void;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, device: TopDeviceSummary | null, flowId?: number) => void;
}

export function TrafficAttributionTable({
  renderBar,
  renderStage,
  diagramModel,
  onToggleLivePause,
  livePaused,
  rows,
  unitMode,
  direction,
  isLiveMode,
  capture,
  selectedFilter,
  collapsedDeviceIds,
  collapsedRouteIds,
  onClearFilter,
  onChangeFilter,
  onSelectDevice,
  onSelectWan,
  onTraceRoute,
}: TrafficAttributionTableProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [expandedDevices, setExpandedDevices] = useState<Set<string>>(() => new Set());
  const [silentExpanded, setSilentExpanded] = useState<boolean | null>(null);
  const [longTailExpanded, setLongTailExpanded] = useState(false);
  const [parentFocus, setParentFocus] = useState<FocusTarget | null>(null);
  const [subRowFocus, setSubRowFocus] = useState<SubRowFocusRef | null>(null);

  const defaultExitLabel = t("overview.watershed.defaultExit");
  const unknownExitLabel = t("overview.flows.exitUnknown");
  const blockedExitLabel = t("overview.flows.blockedExit");
  const defaultFlowLabel = t("overview.flows.defaultFlow");
  const silentRateLabel = t("insights.traffic.table.silentRate");

  const sourceLabelFor = useCallback(
    (kind: TrafficSourceKind): string => {
      switch (kind) {
        case "router":
          return t("insights.traffic.sourceRouterTag");
        case "external":
          return t("insights.traffic.sourceExternalTag");
        case "unidentified":
          return t("insights.traffic.sourceUnidentifiedTag");
        default:
          return t("insights.traffic.sourceLanTag");
      }
    },
    [t],
  );

  const formatRowFlow = useCallback(
    (row: TrafficAttributionRow) =>
      formatFlowLabel(t, {
        flowId: row.flowId,
        isDefault: row.isDefault,
        isUnattributed: row.isUnattributed,
        routeLabel: row.routeLabel,
      }),
    [t],
  );

  const {
    allGroups,
    flowMetaMap,
    exitLabelMap,
    totalAllMetric,
    hasConnectColumn,
    primaryHistoryDeviceIds,
  } = useMemo(
    () =>
      buildAttributionCatalog(rows, unitMode, {
        formatFlow: formatRowFlow,
        defaultExitLabel,
        unknownExitLabel,
        blockedExitLabel,
      }),
    [rows, unitMode, formatRowFlow, defaultExitLabel, unknownExitLabel, blockedExitLabel],
  );

  const watershedExtId = selectedFilter ? `watershed:${selectedFilter.kind}:${selectedFilter.id}` : null;
  const externalFilters = useMemo<ExternalCollectionFilter<DeviceAttributionGroup>[]>(() => {
    if (!selectedFilter || !watershedExtId) return [];
    const kindLabel = t(
      selectedFilter.kind === "device"
        ? "insights.traffic.table.diagramFilterDevice"
        : "insights.traffic.table.diagramFilterRoute",
    );
    return [
      {
        id: watershedExtId,
        key: selectedFilter.kind,
        label: kindLabel,
        valueLabel: selectedFilter.label,
        predicate: (group) => {
          if (selectedFilter.kind === "device") {
            return selectedFilter.id === "dev:other"
              ? collapsedDeviceIds.has(group.deviceId)
              : group.deviceId === selectedFilter.id;
          }
          return selectedFilter.id === "route:other"
            ? group.rows.some((r) => collapsedRouteIds.has(r.routeId))
            : group.rows.some((r) => r.routeId === selectedFilter.id);
        },
        onRemove: onClearFilter,
      },
    ];
  }, [selectedFilter, watershedExtId, collapsedDeviceIds, collapsedRouteIds, onClearFilter, t]);

  const presets = useMemo<CollectionPreset<DeviceAttributionGroup>[]>(
    () => [
      {
        id: "active",
        label: t("insights.traffic.table.presetActive"),
        predicate: (group) =>
          unitMode === "bps" ? group.totalThroughput > 0 : primaryHistoryDeviceIds.has(group.deviceId),
      },
      { id: "all", label: t("insights.traffic.table.presetAll"), predicate: () => true, isAll: true },
      {
        id: "unattributed",
        label: t("insights.traffic.table.presetUnattributed"),
        predicate: (group) => group.hasUnattributed,
      },
      {
        id: "router",
        label: t("insights.traffic.table.presetRouter"),
        predicate: (group) => group.sourceKind === "router",
      },
    ],
    [t, unitMode, primaryHistoryDeviceIds],
  );

  const facets = useMemo<FacetSpec<DeviceAttributionGroup>[]>(
    () => [
      {
        id: "route",
        label: t("insights.traffic.table.facetFlow"),
        multi: true,
        getValues: (group) => group.flowIds,
        formatOption: (value) => {
          const meta = flowMetaMap.get(value);
          return { label: meta?.label ?? value, color: meta?.color };
        },
      },
      {
        id: "exit",
        label: t("insights.traffic.table.facetExit"),
        multi: true,
        getValues: (group) => group.exitIds,
        formatOption: (value) => ({ label: exitLabelMap.get(value) ?? value }),
      },
      {
        id: "source",
        label: t("insights.traffic.table.facetSource"),
        multi: true,
        getValues: (group) => [group.sourceKind],
        formatOption: (value) => ({
          label: SOURCE_KEYS.includes(value as TrafficSourceKind)
            ? sourceLabelFor(value as TrafficSourceKind)
            : value,
        }),
      },
    ],
    [t, flowMetaMap, exitLabelMap, sourceLabelFor],
  );

  const routerSelfLabel = t("insights.traffic.routerSelf");
  const comparators = useMemo(() => createTrafficComparators(routerSelfLabel), [routerSelfLabel]);

  const getGroupTextFields = useCallback(
    (group: DeviceAttributionGroup) => ({
      texts: [
        group.primary.deviceDisplayName,
        group.primary.deviceName,
        group.sourceKind === "router" ? routerSelfLabel : null,
        sourceLabelFor(group.sourceKind),
        ...group.flowIds.map((id) => flowMetaMap.get(id)?.label ?? ""),
        ...group.exitIds.map((id) => exitLabelMap.get(id) ?? ""),
      ],
      ips: [group.primary.deviceIp, group.primary.device?.ip, group.primary.device?.ipv6],
      macs: [group.primary.device?.mac],
    }),
    [flowMetaMap, exitLabelMap, sourceLabelFor, routerSelfLabel],
  );

  const tokenMatchers = useMemo<Record<string, (item: DeviceAttributionGroup, value: string) => boolean>>(
    () => ({
      flow: (group, needle) => group.rows.some((row) => rowMatchesFlowNeedle(row, needle, flowMetaMap)),
      exit: (group, needle) => group.rows.some((row) => rowMatchesExitNeedle(row, needle, exitLabelMap)),
      source: (group, needle) =>
        group.sourceKind === needle.trim().toLowerCase()
        || matchesText(sourceLabelFor(group.sourceKind), needle),
      ip: (group, needle) =>
        matchesIp(group.primary.deviceIp, needle)
        || matchesIp(group.primary.device?.ip, needle)
        || matchesIp(group.primary.device?.ipv6, needle),
    }),
    [flowMetaMap, exitLabelMap, sourceLabelFor],
  );

  const searchConfig = useMemo(
    () => ({
      getTextFields: getGroupTextFields,
      tokenKeys: TOKEN_KEYS,
      tokenLabels: {
        flow: t("insights.traffic.table.facetFlow"),
        exit: t("insights.traffic.table.facetExit"),
        source: t("insights.traffic.table.facetSource"),
        ip: t("insights.traffic.table.tokenIp"),
      },
      tokenMatchers,
      formatTokenValue: (key: string, value: string) => {
        if (key === "flow") return resolveReadableFlowToken(value, flowMetaMap, defaultFlowLabel);
        if (key === "source" && SOURCE_KEYS.includes(value as TrafficSourceKind)) {
          return sourceLabelFor(value as TrafficSourceKind);
        }
        return value;
      },
      textConditionLabel: t("collection.searchLabel"),
    }),
    [getGroupTextFields, tokenMatchers, flowMetaMap, defaultFlowLabel, sourceLabelFor, t],
  );

  const projectMatchedItem = useCallback(
    (
      group: DeviceAttributionGroup,
      ctx: {
        selectedFacets: Readonly<Record<string, readonly string[]>>;
        parsedQuery: ParsedQuery;
        excludedExternalId?: string;
      },
    ) =>
      projectAttributionGroup(
        group,
        {
          selectedRouteId:
            selectedFilter?.kind === "route" && ctx.excludedExternalId !== watershedExtId
              ? selectedFilter.id
              : null,
          collapsedRouteIds,
          selectedRouteFacets: ctx.selectedFacets.route,
          selectedExitFacets: ctx.selectedFacets.exit,
          parsedQuery: ctx.parsedQuery,
          flowMetaMap,
          exitLabelMap,
        },
        unitMode,
      ),
    [selectedFilter, watershedExtId, collapsedRouteIds, flowMetaMap, exitLabelMap, unitMode],
  );

  const getGroupId = useCallback((group: DeviceAttributionGroup) => group.deviceId, []);

  const collection = useCollectionView<DeviceAttributionGroup>({
    items: allGroups,
    getId: getGroupId,
    search: searchConfig,
    presets,
    defaultPreset: isLiveMode ? "active" : "all",
    fallbackPresetWhenEmpty: "all",
    facets,
    projectMatchedItem,
    comparators,
    defaultSort: DEFAULT_SORT,
    defaultSortDirByKey: DEFAULT_SORT_DIR,
    live: {
      enabled: isLiveMode,
      defaultFrozen: livePaused,
      hysteresisRatio: 1.15,
      getHysteresisMetric: getTrafficHysteresisMetric,
    },
    pageSize: INITIAL_PAGE_SIZE,
    pageStep: MORE_BATCH_SIZE,
    urlSync: { enabled: true, externalTokenParams: EXTERNAL_URL_TOKENS },
    externalFilters,
  });

  // Match live silent devices with the exact same unified query, facet, and row-level projection predicates.
  const rawMatchingSilentGroups = useMemo(() => {
    if (unitMode !== "bps") return [];
    const out: DeviceAttributionGroup[] = [];
    for (const group of allGroups) {
      if (!group.isSilent) continue;
      if (externalFilters.some((ef) => !ef.predicate(group))) continue;
      if (collection.effectivePreset === "unattributed" && !group.hasUnattributed) continue;
      if (collection.effectivePreset === "router" && group.sourceKind !== "router") continue;
      if (!matchesCollectionQuery(group, collection.parsedQuery, getGroupTextFields, tokenMatchers)) continue;
      if (!matchesFacetSelection(group, facets, collection.selectedFacets)) continue;
      const projected = projectMatchedItem(group, {
        selectedFacets: collection.selectedFacets,
        parsedQuery: collection.parsedQuery,
      });
      if (projected) out.push(projected);
    }
    return out;
  }, [
    unitMode,
    allGroups,
    externalFilters,
    collection.effectivePreset,
    collection.parsedQuery,
    collection.selectedFacets,
    getGroupTextFields,
    tokenMatchers,
    facets,
    projectMatchedItem,
  ]);

  const silentFrozen = useLiveOrderFreeze<DeviceAttributionGroup>({
    enabled: isLiveMode,
    frozen: collection.liveLock.isFrozen,
    items: rawMatchingSilentGroups,
    getId: getGroupId,
    sort: SILENT_SORT,
    comparators,
  });

  const { mainRows, allMainCount, bottomGroups, totalDisplayedCount } = useMemo(() => {
    if (unitMode === "bps") {
      const activeMatched = collection.allMatchedItems.filter((g) => !g.isSilent);
      const visibleMain = activeMatched.slice(0, collection.visibleCount);
      const groupsOut: DataTableGroup<DeviceAttributionGroup>[] = [];

      if (silentFrozen.items.length > 0) {
        const isOpen = silentExpanded ?? (activeMatched.length === 0 || collection.effectivePreset === "all");
        const totalSilentConns = silentFrozen.items.reduce((sum, g) => sum + (g.connectCount ?? 0), 0);
        groupsOut.push({
          id: "group:silent",
          title: t("insights.traffic.table.silentGroupTitle", { count: silentFrozen.items.length }),
          summary: t("insights.traffic.table.silentGroupSummary", { count: formatNumber(totalSilentConns) }),
          rows: silentFrozen.items,
          expanded: isOpen,
          onToggle: () => setSilentExpanded(!isOpen),
        });
      }

      return {
        mainRows: visibleMain,
        allMainCount: activeMatched.length,
        bottomGroups: groupsOut,
        totalDisplayedCount:
          collection.effectivePreset === "active" && activeMatched.length > 0
            ? activeMatched.length
            : activeMatched.length + silentFrozen.items.length,
      };
    }

    if (collection.effectivePreset === "all") {
      const { main, longTail } = partitionHistoryLongTail(collection.allMatchedItems, totalAllMetric);
      const groupsOut: DataTableGroup<DeviceAttributionGroup>[] = [];
      if (longTail.length > 0) {
        const tailTotalBytes = longTail.reduce((sum, g) => sum + g.totalThroughput, 0);
        groupsOut.push({
          id: "group:longtail",
          title: t("insights.traffic.table.longTailGroupTitle", { count: longTail.length }),
          summary: t("insights.traffic.table.longTailGroupSummary", { total: formatBytesInline(tailTotalBytes) }),
          rows: longTail,
          expanded: longTailExpanded,
          onToggle: () => setLongTailExpanded((prev) => !prev),
        });
      }
      return {
        mainRows: main.slice(0, collection.visibleCount),
        allMainCount: main.length,
        bottomGroups: groupsOut,
        totalDisplayedCount: collection.allMatchedItems.length,
      };
    }

    return {
      mainRows: collection.visibleItems,
      allMainCount: collection.allMatchedItems.length,
      bottomGroups: [] as DataTableGroup<DeviceAttributionGroup>[],
      totalDisplayedCount: collection.allMatchedItems.length,
    };
  }, [
    unitMode,
    collection.allMatchedItems,
    collection.visibleCount,
    collection.visibleItems,
    collection.effectivePreset,
    silentFrozen.items,
    silentExpanded,
    longTailExpanded,
    totalAllMetric,
    t,
  ]);

  const { setAutoLock } = collection.liveLock;
  const activeExpandedCount = useMemo(() => {
    let count = 0;
    for (const group of mainRows) {
      if (group.rows.length > 1 && expandedDevices.has(group.deviceId)) count++;
    }
    for (const bg of bottomGroups) {
      if (!bg.expanded) continue;
      for (const group of bg.rows) {
        if (group.rows.length > 1 && expandedDevices.has(group.deviceId)) count++;
      }
    }
    return count;
  }, [mainRows, bottomGroups, expandedDevices]);

  useEffect(() => {
    setAutoLock("expanded", activeExpandedCount > 0);
  }, [activeExpandedCount, setAutoLock]);

  useEffect(() => {
    setSilentExpanded(null);
    setLongTailExpanded(false);
  }, [unitMode]);

  const visibleExpandedGroups = useMemo(() => {
    const list: DeviceAttributionGroup[] = [...mainRows];
    for (const bg of bottomGroups) {
      if (bg.expanded) list.push(...bg.rows);
    }
    return list;
  }, [mainRows, bottomGroups]);

  const activeSubRowFocus = useMemo<FocusTarget | null>(
    () => resolveActiveSubRowFocus(subRowFocus, visibleExpandedGroups, expandedDevices, collapsedRouteIds),
    [subRowFocus, visibleExpandedGroups, expandedDevices, collapsedRouteIds],
  );

  useEffect(() => {
    if (subRowFocus && !activeSubRowFocus) {
      setSubRowFocus(null);
    }
  }, [subRowFocus, activeSubRowFocus]);

  const handleSearchFocusChange = useCallback((focused: boolean) => setAutoLock("search", focused), [setAutoLock]);
  const handlePopoverOpenChange = useCallback((open: boolean) => setAutoLock("popover", open), [setAutoLock]);
  const handleTableHoverChange = useCallback((hovered: boolean) => setAutoLock("hover", hovered), [setAutoLock]);
  const handleFocusLockChange = useCallback((focused: boolean) => setAutoLock("focus", focused), [setAutoLock]);
  const handleApplyAllPendingOrder = useCallback(() => {
    collection.liveLock.applyPendingOrder();
    silentFrozen.applyPendingOrder();
  }, [collection.liveLock, silentFrozen]);

  const toggleExpanded = useCallback((deviceId: string) => {
    setExpandedDevices((prev) => {
      const next = new Set(prev);
      if (next.has(deviceId)) next.delete(deviceId);
      else next.add(deviceId);
      return next;
    });
  }, []);

  const filterOnlyFlow = useCallback(
    (routeId: string) => collection.setFacetValues("route", [routeId]),
    [collection],
  );

  const handleParentHoverChange = useCallback(
    (group: DeviceAttributionGroup | null) => {
      if (group) setSubRowFocus(null);
      if (!group || group.isSilent || group.metricValue <= 0) {
        setParentFocus(null);
        return;
      }
      setParentFocus({
        kind: "device",
        id: collapsedDeviceIds.has(group.deviceId) ? "dev:other" : group.deviceId,
      });
    },
    [collapsedDeviceIds],
  );

  const handleSubRowFocus = useCallback((subRow: TrafficAttributionRow | null) => {
    if (!subRow || subRow.metricValue <= 0) {
      setSubRowFocus(null);
      return;
    }
    setSubRowFocus({
      deviceId: subRow.deviceId,
      rowId: subRow.id,
      routeId: subRow.routeId,
    });
  }, []);

  const handleRowActivate = useCallback(
    (group: DeviceAttributionGroup) => {
      if (group.rows.length > 1) toggleExpanded(group.deviceId);
      else if (group.primary.device && group.sourceKind === "lan") onSelectDevice(group.primary.device);
    },
    [toggleExpanded, onSelectDevice],
  );

  const suggestionGroups = useMemo<QuerySuggestionGroup[]>(() => {
    const committedWithoutDraft = parseQuery(
      stripActiveTokenDraft(collection.rawQuery, TOKEN_KEY_SET),
      TOKEN_KEY_SET,
    );
    const scopedGroups: DeviceAttributionGroup[] = [];
    for (const group of allGroups) {
      if (!externalFilters.every((ef) => ef.predicate(group))) continue;
      if (!matchesCollectionQuery(group, committedWithoutDraft, getGroupTextFields, tokenMatchers)) continue;
      const projected = projectAttributionGroup(
        group,
        {
          selectedRouteId: selectedFilter?.kind === "route" ? selectedFilter.id : null,
          collapsedRouteIds,
          parsedQuery: committedWithoutDraft,
          flowMetaMap,
          exitLabelMap,
        },
        unitMode,
      );
      if (projected) scopedGroups.push(projected);
    }
    return buildTrafficSuggestionGroups(scopedGroups, flowMetaMap, exitLabelMap, sourceLabelFor, {
      flow: t("insights.traffic.table.facetFlow"),
      exit: t("insights.traffic.table.facetExit"),
      source: t("insights.traffic.table.facetSource"),
      ip: t("insights.traffic.table.tokenIp"),
    });
  }, [
    allGroups,
    collection.rawQuery,
    externalFilters,
    getGroupTextFields,
    tokenMatchers,
    selectedFilter,
    collapsedRouteIds,
    flowMetaMap,
    exitLabelMap,
    unitMode,
    sourceLabelFor,
    t,
  ]);

  const presetItems = useMemo<ViewPresetItem[]>(
    () =>
      presets.map((preset) => {
        const count = collection.presetCounts.get(preset.id) ?? 0;
        const secondary = preset.id === "unattributed" || preset.id === "router";
        return { id: preset.id, label: preset.label, count, disabled: secondary && count === 0 };
      }),
    [presets, collection.presetCounts],
  );

  const sortOptions = useMemo<ToolbarSortOption[]>(() => {
    const base: ToolbarSortOption[] = [
      { key: "share", label: t("insights.traffic.table.colShare") },
      { key: "download", label: t("insights.traffic.table.colDownload") },
      { key: "upload", label: t("insights.traffic.table.colUpload") },
      { key: "device", label: t("insights.traffic.table.colDevice") },
    ];
    if (unitMode === "bytes" || hasConnectColumn) {
      base.push({ key: "connections", label: t("insights.traffic.table.colConnections") });
    }
    if (unitMode === "bps") base.push({ key: "total", label: t("insights.traffic.table.colTotal") });
    return base;
  }, [t, unitMode, hasConnectColumn]);

  const columns = useMemo<DataTableColumn<DeviceAttributionGroup>[]>(() => {
    const cols: DataTableColumn<DeviceAttributionGroup>[] = [
      {
        id: "device",
        label: t("insights.traffic.table.colDevice"),
        sortKey: "device",
        priority: 0,
        renderCell: (group) => (
          <div className="flex min-w-0 items-center gap-1.5">
            <TrafficExpandButton
              group={group}
              expanded={expandedDevices.has(group.deviceId)}
              reserveSpacer
              onToggle={toggleExpanded}
            />
            <TrafficDeviceIdentity
              group={group}
              capture={capture}
              showQuickActions
              onSelectDevice={onSelectDevice}
              onTraceRoute={onTraceRoute}
            />
          </div>
        ),
      },
      {
        id: "flowExit",
        label: t("insights.traffic.table.colFlowExit"),
        priority: 1,
        renderCell: (group) => (
          <TrafficGroupFlowSummary
            group={group}
            expanded={expandedDevices.has(group.deviceId)}
            primaryFlowLabel={formatRowFlow(group.primary)}
            capture={capture}
            onToggle={toggleExpanded}
            onSelectWan={onSelectWan}
            onTraceRoute={onTraceRoute}
            onFilterOnlyFlow={filterOnlyFlow}
          />
        ),
      },
      {
        id: "download",
        label: t("insights.traffic.table.colDownload"),
        align: "right",
        sortKey: "download",
        priority: 0,
        renderCell: (group) =>
          group.isSilent ? (
            <RateStack download={0} upload={0} unitMode={unitMode} silent silentLabel={silentRateLabel} />
          ) : (
            <MetricCell
              value={group.download}
              unitMode={unitMode}
              emphasized={direction === "download" || direction === "total"}
            />
          ),
      },
      {
        id: "upload",
        label: t("insights.traffic.table.colUpload"),
        align: "right",
        sortKey: "upload",
        priority: 2,
        renderCell: (group) =>
          group.isSilent ? (
            <span className="text-xs text-hint">--</span>
          ) : (
            <MetricCell value={group.upload} unitMode={unitMode} emphasized={direction === "upload"} />
          ),
      },
      {
        id: "share",
        label: t("insights.traffic.table.colShare"),
        align: "right",
        sortKey: "share",
        priority: 1,
        widthClass: "w-[8.5rem]",
        renderCell: (group) => (
          <ShareCell
            metricValue={group.metricValue}
            totalMetric={totalAllMetric}
            color={FLOW_COLOR_CSS[group.primary.routeColorKey]}
          />
        ),
      },
    ];

    if (unitMode === "bytes") {
      cols.push({
        id: "connections",
        label: t("insights.traffic.table.colConnections"),
        align: "right",
        sortKey: "connections",
        priority: 2,
        renderCell: (group) => (
          <span className="text-xs font-medium text-ink">{formatNumber(group.connectCount)}</span>
        ),
      });
    } else {
      cols.push({
        id: "total",
        label: t("insights.traffic.table.colTotal"),
        align: "right",
        sortKey: "total",
        priority: 2,
        renderCell: (group) =>
          group.isSilent ? (
            <span className="text-xs text-hint">--</span>
          ) : (
            <MetricCell value={group.totalThroughput} unitMode="bps" emphasized />
          ),
      });
      if (hasConnectColumn) {
        cols.push({
          id: "connections",
          label: t("insights.traffic.table.colConnections"),
          align: "right",
          sortKey: "connections",
          priority: 2,
          renderCell: (group) => <span className="text-xs text-muted">{formatNumber(group.connectCount)}</span>,
        });
      }
    }

    return cols;
  }, [
    t,
    expandedDevices,
    toggleExpanded,
    capture,
    onSelectDevice,
    onTraceRoute,
    formatRowFlow,
    onSelectWan,
    filterOnlyFlow,
    unitMode,
    direction,
    totalAllMetric,
    silentRateLabel,
    hasConnectColumn,
  ]);

  const totalPendingReorders = collection.liveLock.pendingReorderCount + silentFrozen.pendingReorderCount;
  const remainingMain = Math.max(0, allMainCount - mainRows.length);
  const nextBatchMain = Math.min(MORE_BATCH_SIZE, remainingMain);
  const liveLockTooltip = totalPendingReorders > 0
    ? t("collection.liveLockTipPending", { count: totalPendingReorders })
    : collection.liveLock.isFrozen
      ? t("collection.liveLockTipFrozen")
      : t("collection.liveLockTipLive");

  const formatRecoveryLabel = useCallback(
    (hint: EmptyRecoveryHint) => {
      const cond: ActiveCondition = hint.condition;
      return t("collection.recoverRemove", {
        label: cond.valueLabel ? `${cond.label}: ${cond.valueLabel}` : cond.label,
        count: hint.recoveredCount,
      });
    },
    [t],
  );

  const extraFilterActions = selectedFilter ? (
    <>
      {selectedFilter.kind === "device" && selectedFilter.device ? (
        <Button variant="secondary" size="xs" onClick={() => onSelectDevice(selectedFilter.device!)}>
          {t("insights.traffic.table.inspectDevice")}
        </Button>
      ) : null}
      {selectedFilter.kind === "route"
      && !selectedFilter.isOtherRoutes
      && !capture
      && selectedFilter.sampleDomain ? (
        <Button
          variant="secondary"
          size="xs"
          onClick={() => onTraceRoute(selectedFilter.sampleDomain, null, selectedFilter.flowId)}
        >
          <Compass className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          {t("insights.traffic.table.traceFlow")}
        </Button>
      ) : null}
    </>
  ) : null;

  const isEmptyDataset = allGroups.length === 0;
  const isEmptyFiltered =
    !isEmptyDataset && mainRows.length === 0 && bottomGroups.every((g) => g.rows.length === 0);

  const scopes = useMemo(() => {
    const options = new Map<string, WatershedFilter>();
    for (const group of allGroups) {
      const row = group.primary;
      options.set(group.deviceId, { kind: "device", id: group.deviceId,
        label: group.sourceKind === "router" ? routerSelfLabel : row.deviceDisplayName, device: row.device });
      for (const route of group.rows) {
        if (!options.has(route.routeId)) {
          options.set(route.routeId, { kind: "route", id: route.routeId, label: formatRowFlow(route),
            flowId: route.flowId, sampleDomain: route.sampleDomain });
        }
      }
    }
    if (selectedFilter && !options.has(selectedFilter.id)) options.set(selectedFilter.id, selectedFilter);
    return options;
  }, [allGroups, routerSelfLabel, formatRowFlow, selectedFilter]);
  const flowId = selectedFilter?.kind === "route" ? selectedFilter.flowId : undefined;
  const hasFilters = collection.activeConditions.length > 0;
  const filteredModel = useMemo(() => hasFilters ? projectTrafficDiagram(
    diagramModel, collection.allMatchedItems.flatMap((group) => group.rows), collapsedDeviceIds, collapsedRouteIds,
  ) : null, [hasFilters, diagramModel, collection.allMatchedItems, collapsedDeviceIds, collapsedRouteIds]);

  return (
    <div data-slot="traffic-attribution-table">
      {renderBar({
        scope: (
          <div className="flex min-w-0 items-center gap-1.5 @min-[44rem]/workbench-bar:w-36">
            {flowId !== undefined && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: flowColorForId(flowId) }} />}
            <ScopePicker label={t("insights.traffic.table.scopeLabel")} value={selectedFilter?.id ?? "all"}
              onChange={(id) => onChangeFilter(scopes.get(id) ?? null)}
              all={{ value: "all", label: t("insights.traffic.table.scopeAll") }}
              options={[...scopes.values()].map((item) => ({
                value: item.id, label: item.label,
                code: item.kind === "route" && item.flowId !== undefined ? `#${item.flowId}` : undefined,
                searchText: t(item.kind === "route" ? "insights.traffic.table.facetFlow" : "insights.traffic.table.diagramFilterDevice"),
              }))} />
          </div>
        ),
        search: (
          <div className="flex min-w-0 items-center gap-1">
            <QuerySearch value={collection.rawQuery} onChange={collection.setQuery}
              placeholder={t("insights.traffic.table.searchPlaceholder")} clearLabel={t("collection.searchClear")}
              suggestionsLabel={t("collection.suggestionsLabel")} suggestions={suggestionGroups}
              onSelectToken={collection.upsertToken} onFocusChange={handleSearchFocusChange}
              className="w-full sm:w-full sm:flex-1 lg:w-full @min-[44rem]/workbench-bar:@max-[52rem]/workbench-bar:[&_kbd]:hidden" />
            <InsightsFilters facets={collection.computedFacets}
              toggleFacetValue={collection.toggleFacetValue} clearFacet={collection.clearFacet}
              clearAllFacets={collection.clearAllFacets}
              sort={collection.sort} sortOptions={sortOptions} toggleSort={collection.toggleSort}
              onOpenChange={handlePopoverOpenChange}>
              <ViewPresets items={presetItems} value={collection.effectivePreset} onChange={collection.setPreset}
                ariaLabel={t("insights.traffic.table.presetsLabel")} />
            </InsightsFilters>
          </div>
        ),
        liveLock: isLiveMode && (
          <LiveLock
            isFrozen={collection.liveLock.isFrozen}
            manualPaused={collection.liveLock.manualPaused}
            pendingReorderCount={totalPendingReorders}
            liveLabel={t("collection.live")}
            frozenLabel={t("collection.frozen")}
            pendingLabel={(displayCount) => t("collection.pendingUpdates", { displayCount })}
            tooltip={liveLockTooltip}
            onToggleManual={() => {
              collection.liveLock.toggleManualLock();
              onToggleLivePause();
            }}
            onApplyOrder={handleApplyAllPendingOrder}
          />
        ),
      })}
      {renderStage(filteredModel, activeSubRowFocus ?? parentFocus)}
      {collection.activeConditions.length > 0 && (
        <div className="py-1.5">
        <ActiveFilterBar
          conditions={collection.activeConditions}
          resultSummary={t("collection.resultCount", { count: totalDisplayedCount })}
          clearAllLabel={t("collection.clearAll")}
          removeLabel={(label) => t("collection.removeCondition", { label })}
          extraActions={extraFilterActions}
          onRemove={collection.removeCondition}
          onClearAll={collection.clearAllFilters}
        />
        </div>
      )}
      <InsightsLedger label={t("insights.traffic.table.title")}>
      {isEmptyDataset ? (
        <EmptyResult kind="empty" title={t("insights.traffic.table.empty")} />
      ) : isEmptyFiltered ? (
        <EmptyResult
          kind="filtered"
          title={t("collection.emptyFilteredTitle")}
          description={t("collection.emptyFilteredDesc")}
          recoveryHints={collection.recoveryHints}
          formatRecoveryLabel={formatRecoveryLabel}
          clearAllLabel={t("collection.clearAllFilters")}
          onRemoveCondition={collection.removeCondition}
          onClearAll={collection.clearAllFilters}
        />
      ) : isDesktop ? (
        <DataTable
          columns={columns}
          rows={mainRows}
          groups={bottomGroups}
          getRowId={getGroupId}
          sort={collection.sort}
          onToggleSort={collection.toggleSort}
          onRowActivate={handleRowActivate}
          onRowHoverChange={handleParentHoverChange}
          onTableHoverChange={handleTableHoverChange}
          onFocusLockChange={handleFocusLockChange}
          renderSubRows={(group, { getCellClass }) => {
            if (group.rows.length <= 1 || !expandedDevices.has(group.deviceId)) return null;
            return (
              <Fragment>
                {group.rows.map((subRow) => {
                  const subSilent = unitMode === "bps" && subRow.download + subRow.upload === 0;
                  return (
                    <tr
                      key={subRow.id}
                      onMouseEnter={() => handleSubRowFocus(subRow)}
                      onMouseLeave={() => handleSubRowFocus(null)}
                      onFocus={() => handleSubRowFocus(subRow)}
                      onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                          handleSubRowFocus(null);
                        }
                      }}
                      className="group/subrow bg-surface-subtle/35 transition-colors hover:bg-surface-subtle/65 focus-within:bg-surface-subtle/65"
                    >
                      <td className={cn("py-2", getCellClass(0))}>
                        <div className="flex items-center pl-6 text-hint">
                          <CornerDownRight className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                        </div>
                      </td>
                      <td className={cn("py-2", getCellClass(1))}>
                        <TrafficFlowExitCell
                          row={subRow}
                          flowLabel={formatRowFlow(subRow)}
                          capture={capture}
                          showFilterAction
                          onSelectWan={onSelectWan}
                          onTraceRoute={onTraceRoute}
                          onFilterOnlyFlow={filterOnlyFlow}
                        />
                      </td>
                      <td className={cn("py-2", getCellClass(2))}>
                        {subSilent ? (
                          <span className="text-xs text-hint">{silentRateLabel}</span>
                        ) : (
                          <MetricCell value={subRow.download} unitMode={unitMode} emphasized={direction === "download"} />
                        )}
                      </td>
                      <td className={cn("py-2", getCellClass(3))}>
                        {subSilent ? (
                          <span className="text-xs text-hint">--</span>
                        ) : (
                          <MetricCell value={subRow.upload} unitMode={unitMode} emphasized={direction === "upload"} />
                        )}
                      </td>
                      <td className={cn("py-2", getCellClass(4))}>
                        <ShareCell
                          metricValue={subRow.metricValue}
                          totalMetric={totalAllMetric}
                          color={FLOW_COLOR_CSS[subRow.routeColorKey]}
                        />
                      </td>
                      <td className={cn("py-2", getCellClass(5))}>
                        {unitMode === "bytes" ? (
                          <span className="text-xs text-muted">{formatNumber(subRow.connectCount)}</span>
                        ) : subSilent ? (
                          <span className="text-xs text-hint">--</span>
                        ) : (
                          <MetricCell value={subRow.download + subRow.upload} unitMode="bps" />
                        )}
                      </td>
                      {unitMode === "bps" && hasConnectColumn ? (
                        <td className={cn("py-2", getCellClass(6))}>
                          <span className="text-xs text-hint">
                            {subRow.connectCount !== null ? formatNumber(subRow.connectCount) : "--"}
                          </span>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </Fragment>
            );
          }}
        />
      ) : (
        <DataList
          rows={mainRows}
          groups={bottomGroups}
          getRowId={getGroupId}
          renderItem={(group) => {
            const expanded = group.rows.length > 1 && expandedDevices.has(group.deviceId);
            return (
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <TrafficExpandButton
                      group={group}
                      expanded={expanded}
                      reserveSpacer={false}
                      onToggle={toggleExpanded}
                    />
                    <TrafficDeviceIdentity
                      group={group}
                      capture={capture}
                      onSelectDevice={onSelectDevice}
                      onTraceRoute={onTraceRoute}
                    />
                  </div>
                  <span className="shrink-0 pt-0.5 text-xs font-medium text-muted">
                    {group.isSilent
                      ? `${formatNumber(group.connectCount)} ${t("insights.traffic.connectionsShort")}`
                      : formatShareText(group.metricValue, totalAllMetric)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs">
                  <div className="min-w-0">
                    <TrafficGroupFlowSummary
                      group={group}
                      expanded={expanded}
                      primaryFlowLabel={formatRowFlow(group.primary)}
                      capture={capture}
                      onToggle={toggleExpanded}
                      onSelectWan={onSelectWan}
                      onTraceRoute={onTraceRoute}
                      onFilterOnlyFlow={filterOnlyFlow}
                    />
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <RateStack
                      download={group.download}
                      upload={group.upload}
                      unitMode={unitMode}
                      direction={direction}
                      silent={group.isSilent}
                      silentLabel={silentRateLabel}
                    />
                    {!group.isSilent && unitMode === "bytes" && group.connectCount !== null ? (
                      <span className="text-hint">
                        {formatNumber(group.connectCount)} {t("insights.traffic.connectionsShort")}
                      </span>
                    ) : null}
                  </div>
                </div>

                {expanded ? (
                  <div className="mt-1.5 space-y-1.5 border-l border-hairline pl-3">
                    {group.rows.map((subRow) => (
                      <div key={subRow.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <TrafficFlowExitCell
                          row={subRow}
                          flowLabel={formatRowFlow(subRow)}
                          capture={capture}
                          showFilterAction
                          alwaysShowFilter
                          onSelectWan={onSelectWan}
                          onTraceRoute={onTraceRoute}
                          onFilterOnlyFlow={filterOnlyFlow}
                        />
                        <div className="flex items-center gap-2">
                          <RateStack
                            download={subRow.download}
                            upload={subRow.upload}
                            unitMode={unitMode}
                            direction={direction}
                            silent={unitMode === "bps" && subRow.download + subRow.upload === 0}
                            silentLabel={silentRateLabel}
                          />
                          <span className="text-hint">
                            {formatShareText(subRow.metricValue, totalAllMetric)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          }}
        />
      )}
      </InsightsLedger>
      {
        !isEmptyDataset && !isEmptyFiltered ? (
          <LoadMoreBar
            summary={t("collection.showingSummary", { shown: mainRows.length, total: allMainCount })}
            remainingCount={remainingMain}
            canCollapse={collection.visibleCount > INITIAL_PAGE_SIZE && allMainCount > INITIAL_PAGE_SIZE}
            loadMoreLabel={t("insights.traffic.table.showMoreBatch", {
              next: nextBatchMain,
              total: allMainCount,
            })}
            collapseLabel={t("insights.traffic.table.showLess")}
            onLoadMore={collection.loadMore}
            onCollapse={collection.resetPagination}
          />
        ) : null
      }
    </div>
  );
}
