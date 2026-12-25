import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { ToolbarSortOption } from "@/components/ui/data-view/data-toolbar";
import type { QuerySuggestionGroup } from "@/components/ui/data-view/search-field";
import type { ViewPresetItem } from "@/components/ui/data-view/view-presets";
import {
  matchesCollectionQuery,
  parseQuery,
  stripActiveTokenDraft,
  type FacetSpec,
  type SortDirection,
  type SortSpec,
} from "@/lib/domain/collection";
import type { DeviceTag } from "@/lib/domain/devices";
import { useCollectionView, type CollectionPreset } from "@/lib/hooks/useCollectionView";
import type { DeviceIpSourceKind, DeviceRowView } from "./devices-model";
import {
  buildDeviceSuggestionGroups,
  createDeviceComparators,
  getDeviceHysteresisMetric,
  matchesDeviceToken,
} from "./devices-query-model";

export const DEVICES_INITIAL_PAGE_SIZE = 20;
const MORE_BATCH_SIZE = 20;
const TOKEN_KEYS = ["iface", "source", "tag", "status", "ip", "mac"] as const;
const TOKEN_KEY_SET: ReadonlySet<string> = new Set(TOKEN_KEYS);
const EXTERNAL_URL_TOKENS = ["ip", "mac"] as const;
const DEFAULT_SORT: SortSpec = { key: "rate", dir: "desc" };
const DEFAULT_SORT_DIR: Readonly<Record<string, SortDirection>> = {
  device: "asc",
  ipv4: "asc",
  iface: "asc",
  rate: "desc",
  presence: "desc",
  lastActive: "desc",
};

export function useDevicesCollection(rows: readonly DeviceRowView[], tags: readonly DeviceTag[]) {
  const { t } = useTranslation();

  const tagById = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const ifaceLabelByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) {
      if (!map.has(row.interfaceKey)) {
        map.set(row.interfaceKey, row.interfaceLabel ?? t("devices.facets.unassignedIface"));
      }
    }
    return map;
  }, [rows, t]);

  const sourceLabels = useMemo<Record<DeviceIpSourceKind, string>>(
    () => ({
      static: t("devices.source.static"),
      lease: t("devices.source.lease"),
      arp: t("devices.source.arp"),
      none: t("devices.source.none"),
    }),
    [t],
  );

  const statusLabels = useMemo<Record<string, string>>(
    () => ({
      online: t("devices.statusValues.online"),
      offline: t("devices.statusValues.offline"),
      registered: t("devices.statusValues.registered"),
      bound: t("devices.statusValues.registered"),
      unregistered: t("devices.statusValues.unregistered"),
      unbound: t("devices.statusValues.unregistered"),
      static: t("devices.statusValues.static"),
      unnamed: t("devices.statusValues.unnamed"),
      mismatch: t("devices.statusValues.mismatch"),
    }),
    [t],
  );

  const unassignedIfaceLabel = t("devices.facets.unassignedIface");

  const presets = useMemo<CollectionPreset<DeviceRowView>[]>(
    () => [
      { id: "all", label: t("devices.presets.all"), predicate: () => true, isAll: true },
      { id: "online", label: t("devices.presets.online"), predicate: (row) => row.online },
      { id: "offline", label: t("devices.presets.offline"), predicate: (row) => !row.online },
      { id: "static", label: t("devices.presets.static"), predicate: (row) => row.hasStaticIp },
      {
        id: "unnamed",
        label: t("devices.presets.unnamed"),
        predicate: (row) => row.identityKind === "unnamed",
      },
      {
        id: "mismatch",
        label: t("devices.presets.mismatch"),
        predicate: (row) => row.identityKind === "registered-mismatch",
      },
    ],
    [t],
  );

  const facets = useMemo<FacetSpec<DeviceRowView>[]>(
    () => [
      {
        id: "iface",
        label: t("devices.facets.iface"),
        multi: true,
        getValues: (row) => [row.interfaceKey],
        formatOption: (value) => ({ label: ifaceLabelByKey.get(value) ?? value }),
      },
      {
        id: "source",
        label: t("devices.facets.source"),
        multi: true,
        getValues: (row) => (row.ipSource === "none" ? [] : [row.ipSource]),
        formatOption: (value) => ({
          label: sourceLabels[value as DeviceIpSourceKind] ?? value,
        }),
      },
      {
        id: "tag",
        label: t("devices.facets.tag"),
        multi: true,
        getValues: (row) => (tags.length === 0 ? [] : row.tagIds),
        formatOption: (value) => {
          const found = tagById.get(value);
          return { label: found?.name ?? value, color: found?.color };
        },
      },
    ],
    [t, ifaceLabelByKey, sourceLabels, tags.length, tagById],
  );

  const unnamedLabel = t("devices.identity.unnamed");
  const comparators = useMemo(() => createDeviceComparators(unnamedLabel), [unnamedLabel]);

  const getRowTextFields = useCallback(
    (row: DeviceRowView) => ({
      texts: [
        row.registeredName,
        row.observedHostname,
        row.dnsHostname,
        row.primaryName,
        row.lanName,
        row.ifaceName,
        row.record.binding?.remark,
        sourceLabels[row.ipSource],
        ...row.tagNames,
      ],
      ips: [
        row.ipv4,
        row.record.binding?.ipv4,
        row.record.binding?.ipv6,
        ...row.ipv6Addrs.map((addr) => addr.ip),
      ],
      macs: [row.mac],
    }),
    [sourceLabels],
  );

  const tokenMatchers = useMemo<Record<string, (row: DeviceRowView, value: string) => boolean>>(
    () => ({
      iface: (row, value) =>
        matchesDeviceToken(row, "iface", value, { sourceLabels, statusLabels, unassignedIfaceLabel }),
      source: (row, value) =>
        matchesDeviceToken(row, "source", value, { sourceLabels, statusLabels, unassignedIfaceLabel }),
      tag: (row, value) =>
        matchesDeviceToken(row, "tag", value, { sourceLabels, statusLabels, unassignedIfaceLabel }),
      status: (row, value) =>
        matchesDeviceToken(row, "status", value, { sourceLabels, statusLabels, unassignedIfaceLabel }),
      ip: (row, value) =>
        matchesDeviceToken(row, "ip", value, { sourceLabels, statusLabels, unassignedIfaceLabel }),
      mac: (row, value) =>
        matchesDeviceToken(row, "mac", value, { sourceLabels, statusLabels, unassignedIfaceLabel }),
    }),
    [sourceLabels, statusLabels, unassignedIfaceLabel],
  );

  const searchConfig = useMemo(
    () => ({
      getTextFields: getRowTextFields,
      tokenKeys: TOKEN_KEYS,
      tokenLabels: {
        iface: t("devices.tokens.iface"),
        source: t("devices.tokens.source"),
        tag: t("devices.tokens.tag"),
        status: t("devices.tokens.status"),
        ip: t("devices.tokens.ip"),
        mac: t("devices.tokens.mac"),
      },
      tokenMatchers,
      formatTokenValue: (key: string, value: string) => {
        if (key === "source") return sourceLabels[value.toLowerCase() as DeviceIpSourceKind] ?? value;
        if (key === "status") return statusLabels[value.toLowerCase()] ?? value;
        return value;
      },
      textConditionLabel: t("collection.searchLabel"),
    }),
    [getRowTextFields, tokenMatchers, sourceLabels, statusLabels, t],
  );

  const getRowId = useCallback((row: DeviceRowView) => row.id, []);

  const collection = useCollectionView<DeviceRowView>({
    items: rows,
    getId: getRowId,
    search: searchConfig,
    presets,
    defaultPreset: "all",
    facets,
    comparators,
    defaultSort: DEFAULT_SORT,
    defaultSortDirByKey: DEFAULT_SORT_DIR,
    live: {
      enabled: true,
      hysteresisRatio: 1.15,
      getHysteresisMetric: getDeviceHysteresisMetric,
    },
    pageSize: DEVICES_INITIAL_PAGE_SIZE,
    pageStep: MORE_BATCH_SIZE,
    urlSync: { enabled: true, externalTokenParams: EXTERNAL_URL_TOKENS },
  });

  const suggestionGroups = useMemo<QuerySuggestionGroup[]>(() => {
    const committedWithoutDraft = parseQuery(
      stripActiveTokenDraft(collection.rawQuery, TOKEN_KEY_SET),
      TOKEN_KEY_SET,
    );
    const scopedRows = rows.filter((row) =>
      matchesCollectionQuery(row, committedWithoutDraft, getRowTextFields, tokenMatchers),
    );
    return buildDeviceSuggestionGroups(scopedRows, {
      tokens: {
        iface: t("devices.tokens.iface"),
        source: t("devices.tokens.source"),
        tag: t("devices.tokens.tag"),
        status: t("devices.tokens.status"),
        ip: t("devices.tokens.ip"),
        mac: t("devices.tokens.mac"),
      },
      sourceLabels,
      statusLabels,
      unassignedIfaceLabel,
    });
  }, [
    rows,
    collection.rawQuery,
    getRowTextFields,
    tokenMatchers,
    sourceLabels,
    statusLabels,
    unassignedIfaceLabel,
    t,
  ]);

  const presetItems = useMemo<ViewPresetItem[]>(
    () =>
      presets.map((preset) => {
        const count = collection.presetCounts.get(preset.id) ?? 0;
        const secondary = preset.id === "static" || preset.id === "unnamed" || preset.id === "mismatch";
        return {
          id: preset.id,
          label: preset.label,
          count,
          disabled: secondary && count === 0,
          dividerBefore: preset.id === "static",
        };
      }),
    [presets, collection.presetCounts],
  );

  const sortOptions = useMemo<ToolbarSortOption[]>(
    () => [
      { key: "rate", label: t("devices.columns.rate") },
      { key: "device", label: t("devices.columns.device") },
      { key: "ipv4", label: t("devices.columns.ipv4") },
      { key: "iface", label: t("devices.columns.iface") },
      { key: "presence", label: t("devices.columns.presence") },
      { key: "lastActive", label: t("devices.columns.lastActive") },
    ],
    [t],
  );

  return { collection, getRowId, presetItems, sortOptions, suggestionGroups };
}
