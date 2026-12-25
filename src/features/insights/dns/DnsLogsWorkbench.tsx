import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Database } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { QuerySuggestionGroup } from "@/components/ui/data-view/search-field";
import type { ViewPresetItem } from "@/components/ui/data-view/view-presets";
import type { DnsLogItem, DnsSortKey, SortOrder } from "@/lib/api/insights-meta";
import {
  removeQueryText,
  removeQueryToken,
  upsertQueryToken,
  type ActiveCondition,
} from "@/lib/domain/collection";
import { normalizeIp } from "@/lib/domain/flow-identity";
import type { TopDeviceSummary } from "@/lib/domain/overview";
import { DnsLogDetailModal } from "./DnsLogDetailModal";
import { DnsLogsTable } from "./DnsLogsTable";
import { DnsSummaryStrip } from "./DnsSummaryStrip";
import {
  DNS_PRESETS,
  DNS_QUERY_TYPES,
  DNS_TOKEN_KEY_SET,
  readDnsStateFromSearchParams,
  SLOW_QUERY_THRESHOLD_MS,
  writeDnsStateToSearchParams,
  type DnsPresetId,
  type DnsWindowKey,
} from "./model";
import { useDnsLogsData } from "./useDnsLogsData";

const DomainTraceDrawer = lazy(() =>
  import("@/features/diagnostics/DomainTraceDrawer").then((mod) => ({ default: mod.DomainTraceDrawer })),
);

const PAGE_SIZE = 30;

export function DnsLogsWorkbench() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initial = useMemo(() => readDnsStateFromSearchParams(searchParams), [searchParams]);
  const [windowKey, setWindowKey] = useState<DnsWindowKey>(initial.window);
  const [preset, setPreset] = useState<DnsPresetId>(initial.preset);
  const [rawQuery, setRawQuery] = useState<string>(initial.rawQuery);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initial.rawQuery);
  const [sort, setSort] = useState<{ key: DnsSortKey; order: SortOrder }>({ key: "time", order: "desc" });
  const [offset, setOffset] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedLog, setSelectedLog] = useState<DnsLogItem | null>(null);
  const [traceTarget, setTraceTarget] = useState<{
    domain: string;
    flowId: number;
    device: TopDeviceSummary | null;
  } | null>(null);

  const inboundSig = `${initial.window}|${initial.preset}|${initial.rawQuery}`;
  const [lastInboundSig, setLastInboundSig] = useState(inboundSig);
  if (lastInboundSig !== inboundSig) {
    setLastInboundSig(inboundSig);
    setWindowKey(initial.window);
    setPreset(initial.preset);
    setRawQuery(initial.rawQuery);
    setDebouncedQuery(initial.rawQuery);
    setOffset(0);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(rawQuery);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  const syncUrl = useCallback(
    (next: { window: DnsWindowKey; preset: DnsPresetId; rawQuery: string }) => {
      setLastInboundSig(`${next.window}|${next.preset}|${next.rawQuery}`);
      const params = writeDnsStateToSearchParams(searchParams, next);
      if (params.toString() !== searchParams.toString()) {
        setSearchParams(params, { replace: true });
      }
    },
    [searchParams, setSearchParams],
  );

  const vm = useDnsLogsData({
    window: windowKey,
    preset,
    debouncedQuery,
    sort,
    offset,
    pageSize: PAGE_SIZE,
    refreshNonce,
  });

  const handleWindowChange = (nextWindow: DnsWindowKey) => {
    setWindowKey(nextWindow);
    setOffset(0);
    syncUrl({ window: nextWindow, preset, rawQuery });
  };

  const handlePresetChange = (nextId: string) => {
    const nextPreset = (DNS_PRESETS.find((id) => id === nextId) ?? "all") as DnsPresetId;
    setPreset(nextPreset);
    setOffset(0);
    syncUrl({ window: windowKey, preset: nextPreset, rawQuery });
  };

  const handleQueryChange = (nextQuery: string) => {
    setRawQuery(nextQuery);
    setOffset(0);
    syncUrl({ window: windowKey, preset, rawQuery: nextQuery });
  };

  const handleSelectToken = useCallback(
    (key: string, value: string) => {
      const nextQuery = upsertQueryToken(rawQuery, key, value, DNS_TOKEN_KEY_SET);
      setRawQuery(nextQuery);
      setDebouncedQuery(nextQuery);
      setOffset(0);
      syncUrl({ window: windowKey, preset, rawQuery: nextQuery });
    },
    [preset, rawQuery, syncUrl, windowKey],
  );

  const handleClearAll = () => {
    setPreset("all");
    setRawQuery("");
    setDebouncedQuery("");
    setOffset(0);
    syncUrl({ window: windowKey, preset: "all", rawQuery: "" });
  };

  const handleToggleSort = (key: string) => {
    if (key !== "time" && key !== "domain" && key !== "duration") return;
    setOffset(0);
    setSort((prev) =>
      prev.key === key
        ? { key, order: prev.order === "desc" ? "asc" : "desc" }
        : { key, order: key === "domain" ? "asc" : "desc" },
    );
  };

  // Show honest window-level summary counts ONLY when no extra search filters narrow the logs.
  const hasSearchFilter = Boolean(debouncedQuery.trim());
  const presetItems = useMemo<ViewPresetItem[]>(() => {
    const s = vm.summary;
    const countFor = (id: DnsPresetId): number | undefined => {
      if (!s || hasSearchFilter) return undefined;
      switch (id) {
        case "all": return s.queries;
        case "block": return s.blocked;
        case "filter": return s.filtered;
        case "error": return s.errors;
        case "hit": return s.cacheHits;
        case "slow": return undefined;
      }
    };
    return DNS_PRESETS.map((id) => ({
      id,
      label: t(`dnsLogs.presets.${id}`),
      count: countFor(id),
    }));
  }, [vm.summary, hasSearchFilter, t]);

  const suggestionGroups = useMemo<QuerySuggestionGroup[]>(() => {
    const flowEntries = [...vm.flows.values()].sort((a, b) => a.flowId - b.flowId);
    return [
      {
        key: "domain",
        label: t("dnsLogs.tokenDomain"),
        options: (vm.summary?.domains ?? []).slice(0, 6).map((d) => ({
          value: d.name,
          label: d.name,
          count: d.count,
        })),
      },
      {
        key: "src",
        label: t("dnsLogs.tokenSrc"),
        options: (vm.summary?.clients ?? []).slice(0, 6).map((c) => ({
          value: c.name,
          label: c.name,
          count: c.count,
        })),
      },
      {
        key: "type",
        label: t("dnsLogs.tokenType"),
        options: DNS_QUERY_TYPES.map((rr) => ({ value: rr, label: rr })),
      },
      {
        key: "flow",
        label: t("dnsLogs.tokenFlow"),
        options: flowEntries.map((flow) => ({
          value: String(flow.flowId),
          label: flow.label,
          color: flow.color,
        })),
      },
    ];
  }, [vm.flows, vm.summary, t]);

  const activeConditions = useMemo<ActiveCondition[]>(() => {
    const list: ActiveCondition[] = [];
    const pf = vm.parsedFilters;
    if (preset === "slow") {
      list.push({
        id: "preset:slow",
        kind: "preset",
        key: "preset",
        label: t("dnsLogs.tokenSlow"),
        valueLabel: t("dnsLogs.slowValue", { ms: SLOW_QUERY_THRESHOLD_MS }),
      });
    } else if (preset !== "all") {
      list.push({ id: `preset:${preset}`, kind: "preset", key: "preset", label: t(`dnsLogs.presets.${preset}`) });
    }
    if (pf.domain) {
      list.push({ id: "token:domain", kind: "token", key: "domain", value: pf.domain, label: t("dnsLogs.tokenDomain"), valueLabel: pf.domain });
    }
    if (pf.srcIp) {
      list.push({ id: "token:src", kind: "token", key: "src", value: pf.srcIp, label: t("dnsLogs.tokenSrc"), valueLabel: pf.srcIp });
    }
    if (pf.queryType) {
      list.push({ id: "token:type", kind: "token", key: "type", value: pf.queryType, label: t("dnsLogs.tokenType"), valueLabel: pf.queryType });
    }
    if (pf.flowId !== undefined) {
      const meta = vm.flows.get(pf.flowId);
      list.push({
        id: "token:flow",
        kind: "token",
        key: "flow",
        value: String(pf.flowId),
        label: t("dnsLogs.tokenFlow"),
        valueLabel: meta?.label ?? `#${pf.flowId}`,
      });
    }
    if (pf.status && preset === "all") {
      list.push({
        id: "token:status",
        kind: "token",
        key: "status",
        value: pf.status,
        label: t("dnsLogs.tokenStatus"),
        valueLabel: t(`dnsLogs.outcomes.${pf.status}`),
      });
    }
    return list;
  }, [vm.parsedFilters, vm.flows, preset, t]);

  const handleRemoveCondition = (id: string) => {
    if (id.startsWith("preset:")) {
      handlePresetChange("all");
      return;
    }
    const cond = activeConditions.find((c) => c.id === id);
    if (!cond || !cond.value) return;
    let nextQuery = removeQueryToken(rawQuery, cond.key, cond.value, DNS_TOKEN_KEY_SET);
    if (nextQuery === rawQuery && (cond.key === "domain" || cond.key === "src")) {
      nextQuery = removeQueryText(rawQuery, DNS_TOKEN_KEY_SET);
    }
    setRawQuery(nextQuery);
    setDebouncedQuery(nextQuery);
    setOffset(0);
    syncUrl({ window: windowKey, preset, rawQuery: nextQuery });
  };

  const handleTraceDomain = (domain: string, flowId: number, clientIp: string) => {
    const matchedDevice =
      vm.overview?.topDevices.find((d) => d.ip === clientIp || d.ipv6 === clientIp)
      ?? vm.overview?.liveSilentDevices?.find((d) => d.ip === clientIp || d.ipv6 === clientIp)
      ?? null;
    if (vm.overview) {
      setTraceTarget({ domain, flowId, device: matchedDevice });
    } else {
      navigate(`/?trace=${encodeURIComponent(domain)}`);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 lg:px-7">
      <section
        data-slot="dns-logs-workbench"
        aria-busy={vm.isFetching}
        className="rounded-card border border-hairline bg-surface shadow-card"
      >
        {vm.collectorDisabled ? (
          <div
            data-slot="dns-collector-disabled"
            role="status"
            className="flex flex-col items-center gap-2 px-5 py-12 text-center"
          >
            <CircleAlert className="size-5 text-warn" strokeWidth={1.7} aria-hidden="true" />
            <p className="text-sm font-medium text-ink">{t("dnsLogs.collectorDisabledTitle")}</p>
            <p className="max-w-lg text-xs leading-relaxed text-muted">{t("dnsLogs.collectorDisabledDesc")}</p>
          </div>
        ) : (
          <>
            <DnsSummaryStrip
              summary={vm.summary}
              window={vm.effectiveWindow}
              historyAvailable={vm.dnsHistoryAvailable}
              isLoading={vm.summaryLoading}
              isFetching={vm.isFetching}
              isError={vm.summaryError}
              onWindowChange={handleWindowChange}
              onRefresh={() => {
                setRefreshNonce((n) => n + 1);
                vm.refreshAll();
              }}
            />

            {!vm.dnsHistoryAvailable && vm.capabilitiesResolved ? (
              <div
                data-slot="dns-history-unavailable"
                role="status"
                className="flex flex-col items-center gap-2 border-t border-hairline px-5 py-10 text-center"
              >
                <Database className="size-5 text-hint" strokeWidth={1.6} aria-hidden="true" />
                <p className="text-sm font-medium text-ink">{t("dnsLogs.historyUnavailableTitle")}</p>
                <p className="max-w-lg text-xs leading-relaxed text-muted">{t("dnsLogs.historyUnavailableDesc")}</p>
              </div>
            ) : (
              <DnsLogsTable
                items={vm.logsPage?.items ?? []}
                total={vm.logsPage?.total ?? 0}
                offset={offset}
                pageSize={PAGE_SIZE}
                preset={preset}
                presetItems={presetItems}
                rawQuery={rawQuery}
                suggestionGroups={suggestionGroups}
                activeConditions={activeConditions}
                sort={sort}
                flows={vm.flows}
                deviceByIp={vm.deviceByIp}
                isLoading={vm.logsLoading}
                isFetching={vm.logsFetching}
                isError={vm.logsError}
                onPresetChange={handlePresetChange}
                onQueryChange={handleQueryChange}
                onSelectToken={handleSelectToken}
                onRemoveCondition={handleRemoveCondition}
                onClearAll={handleClearAll}
                onToggleSort={handleToggleSort}
                onChangeOffset={setOffset}
                onRetry={vm.refreshAll}
                onSelectRow={setSelectedLog}
              />
            )}
          </>
        )}
      </section>

      <DnsLogDetailModal
        item={selectedLog}
        flowMeta={selectedLog ? (vm.flows.get(selectedLog.flowId) ?? null) : null}
        deviceName={selectedLog ? (vm.deviceByIp.get(normalizeIp(selectedLog.client)) ?? null) : null}
        overview={vm.overview}
        onClose={() => setSelectedLog(null)}
        onFilterByClient={(ip) => handleSelectToken("src", ip)}
        onTraceDomain={handleTraceDomain}
      />

      {traceTarget && vm.overview ? (
        <Suspense fallback={null}>
          <DomainTraceDrawer
            open
            onOpenChange={(open) => { if (!open) setTraceTarget(null); }}
            snapshot={vm.overview}
            initialDomain={traceTarget.domain}
            deviceContext={traceTarget.device}
            flowId={traceTarget.flowId}
            onManageNetwork={() => navigate("/network/flows")}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
