import { useEffect, useMemo, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import { DataView } from "@/components/ui/data-view/data-view";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { QuerySearch, type QuerySuggestionGroup } from "@/components/ui/data-view/search-field";
import { DataTable, type DataTableColumn } from "@/components/ui/data-view/table";
import { ViewPresets, type ViewPresetItem } from "@/components/ui/data-view/view-presets";
import { Input } from "@/components/ui/input";
import type { DnsLogItem, DnsOutcome, DnsSortKey, SortOrder } from "@/lib/api/insights-meta";
import type { ActiveCondition, SortSpec } from "@/lib/domain/collection";
import { normalizeIp } from "@/lib/domain/flow-identity";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatLatency, formatNumber } from "@/lib/utils";
import { computeServerPageBounds } from "../connections/guards";
import type { FlowDisplayMeta } from "../connections/model";
import { SLOW_QUERY_THRESHOLD_MS, type DnsPresetId } from "./model";

function formatLogTime(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "--";
  return new Date(ms).toLocaleTimeString(locale, { hour12: false });
}

function latencyMicroBarPct(ms: number): number {
  if (ms < 20) return 0;
  // Log scale from 20ms..1000ms for restrained inline visual priority on elevated rows.
  const norm = Math.log1p(ms) / Math.log1p(1000);
  return Math.max(14, Math.min(100, Math.round(norm * 100)));
}

function DnsTableOutcome({ outcome, label }: { outcome: DnsOutcome; label: string }) {
  const tones: Record<DnsOutcome, string> = {
    hit: "bg-cache",
    local: "bg-cache",
    normal: "bg-dns-miss",
    nxdomain: "bg-dns-miss",
    error: "bg-danger",
    block: "bg-dns-block",
    filter: "bg-dns-filter",
  };
  return (
    <span
      data-slot="dns-outcome"
      data-outcome={outcome}
      className="inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted"
    >
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", tones[outcome])} />
      <span>{label}</span>
    </span>
  );
}

interface IndexedDnsLogRow {
  item: DnsLogItem;
  rowId: string;
}

interface DnsLogsTableProps {
  items: readonly DnsLogItem[];
  total: number;
  offset: number;
  pageSize: number;
  preset: DnsPresetId;
  presetItems: readonly ViewPresetItem[];
  rawQuery: string;
  suggestionGroups: readonly QuerySuggestionGroup[];
  activeConditions: readonly ActiveCondition[];
  sort: { key: DnsSortKey; order: SortOrder };
  flows: ReadonlyMap<number, FlowDisplayMeta>;
  deviceByIp: ReadonlyMap<string, string>;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  onPresetChange: (id: string) => void;
  onQueryChange: (next: string) => void;
  onSelectToken: (key: string, value: string) => void;
  onRemoveCondition: (id: string) => void;
  onClearAll: () => void;
  onToggleSort: (key: string) => void;
  onChangeOffset: (next: number) => void;
  onRetry: () => void;
  onSelectRow: (item: DnsLogItem) => void;
  onRowFocusLockChange: (locked: boolean) => void;
}

export function DnsLogsTable({
  items,
  total,
  offset,
  pageSize,
  preset,
  presetItems,
  rawQuery,
  suggestionGroups,
  activeConditions,
  sort,
  flows,
  deviceByIp,
  isLoading,
  isFetching,
  isError,
  onPresetChange,
  onQueryChange,
  onSelectToken,
  onRemoveCondition,
  onClearAll,
  onToggleSort,
  onChangeOffset,
  onRetry,
  onSelectRow,
  onRowFocusLockChange,
}: DnsLogsTableProps) {
  const { t, i18n } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const indexedRows = useMemo<IndexedDnsLogRow[]>(() => {
    const occurrences = new Map<string, number>();
    return items.map((item) => {
      // Landscape sends event fields without an ID. Only identical events share an occurrence counter.
      const identity = JSON.stringify([
        item.timestampMs, item.client, item.domain, item.queryType, item.flowId,
        item.durationMs, item.outcome, item.responseCode, item.answers,
      ]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      return { item, rowId: `${identity}:${occurrence}` };
    });
  }, [items]);

  const mobileRowsVisible = !isDesktop && !isLoading && !isError && indexedRows.length > 0;
  const onRowFocusLockChangeRef = useRef(onRowFocusLockChange);
  onRowFocusLockChangeRef.current = onRowFocusLockChange;
  useEffect(() => {
    if (mobileRowsVisible) return () => onRowFocusLockChangeRef.current(false);
  }, [mobileRowsVisible]);

  const columns = useMemo<DataTableColumn<IndexedDnsLogRow>[]>(
    () => [
      {
        id: "time",
        label: t("dnsLogs.table.colTime"),
        sortKey: "time",
        priority: 1,
        renderCell: ({ item }) => (
          <span className="font-mono text-xs text-muted">{formatLogTime(item.timestampMs, i18n.language)}</span>
        ),
      },
      {
        id: "domain",
        label: t("dnsLogs.table.colDomain"),
        sortKey: "domain",
        priority: 0,
        renderCell: ({ item }) => (
          <div className="min-w-0 max-w-[20rem]">
            <div className="flex items-center gap-1 text-xs font-medium">
              <TruncateMiddle value={item.domain} maxLen={36} mono tone="ink" />
              <CopyChip
                value={item.domain}
                display=""
                copyLabel={t("collection.copyValue", { value: item.domain })}
                copiedLabel={t("collection.copied")}
              />
            </div>
            {item.answers.length > 0 ? (
              <p className="truncate font-mono text-[0.6875rem] text-hint">
                {item.answers[0]}
                {item.answers.length > 1
                  ? ` · ${t("dnsLogs.table.answersCount", { count: item.answers.length })}`
                  : ""}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "type",
        label: t("dnsLogs.table.colType"),
        priority: 1,
        renderCell: ({ item }) => (
          <span className="font-mono text-xs text-muted">{item.queryType}</span>
        ),
      },
      {
        id: "outcome",
        label: t("dnsLogs.table.colStatus"),
        priority: 0,
        renderCell: ({ item }) => (
          <div className="inline-flex items-center gap-1.5">
            <DnsTableOutcome outcome={item.outcome} label={t(`dnsLogs.outcomes.${item.outcome}`)} />
            {item.responseCode && item.responseCode !== "NOERROR" ? (
              <span className="font-mono text-[0.6875rem] text-hint">{item.responseCode}</span>
            ) : null}
          </div>
        ),
      },
      {
        id: "duration",
        label: t("dnsLogs.table.colLatency"),
        align: "right",
        sortKey: "duration",
        priority: 0,
        renderCell: ({ item }) => {
          const slow = item.durationMs >= SLOW_QUERY_THRESHOLD_MS;
          const severe = item.durationMs >= 500 || item.outcome === "error";
          const barPct = latencyMicroBarPct(item.durationMs);
          return (
            <div className="inline-flex items-center justify-end gap-2">
              {barPct > 0 ? (
                <span aria-hidden="true" className="hidden h-1 w-10 overflow-hidden rounded-full bg-surface-subtle sm:block">
                  <span
                    className={cn(
                      "ml-auto block h-full rounded-full",
                      severe ? "bg-danger" : slow ? "bg-warn" : "bg-latency/75",
                    )}
                    style={{ width: `${barPct}%` }}
                  />
                </span>
              ) : null}
              <span
                className={cn(
                  "font-mono text-xs whitespace-nowrap",
                  severe && slow ? "font-semibold text-danger" : slow ? "font-semibold text-warn" : "text-ink",
                )}
              >
                {formatLatency(item.durationMs)}
              </span>
            </div>
          );
        },
      },
      {
        id: "client",
        label: t("dnsLogs.table.colClient"),
        priority: 2,
        renderCell: ({ item }) => {
          const devName = deviceByIp.get(normalizeIp(item.client));
          return (
            <div className="min-w-0 max-w-[14rem]">
              <CopyChip
                value={item.client}
                size="sm"
                copyLabel={t("collection.copyValue", { value: item.client })}
                copiedLabel={t("collection.copied")}
              />
              {devName ? <p className="truncate pl-1 text-[0.6875rem] text-hint">{devName}</p> : null}
            </div>
          );
        },
      },
      {
        id: "flow",
        label: t("dnsLogs.table.colFlow"),
        priority: 3,
        renderCell: ({ item }) => {
          const meta = flows.get(item.flowId);
          return (
            <FlowChip
              label={meta?.label ?? `#${item.flowId}`}
              color={meta?.color ?? "var(--vista-flow-slate)"}
              muted={item.flowId === 0}
              onClick={() => onSelectToken("flow", String(item.flowId))}
            />
          );
        },
      },
    ],
    [deviceByIp, flows, i18n.language, onSelectToken, t],
  );

  const page = computeServerPageBounds({
    total,
    offset,
    pageSize,
    shownCount: indexedRows.length,
  });
  const pageCount = Math.ceil(Math.min(total, page.maxReachableItems) / pageSize);
  const currentPage = Math.floor(page.clampedOffset / pageSize) + 1;
  const sortSpec: SortSpec = { key: sort.key, dir: sort.order };

  return (
    <DataView
      variant="embedded"
      dataSlot="dns-logs-table"
      header={
        <ViewPresets
          items={presetItems}
          value={preset}
          onChange={onPresetChange}
          ariaLabel={t("dnsLogs.presetsLabel")}
        />
      }
      toolbar={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <QuerySearch
            value={rawQuery}
            onChange={onQueryChange}
            placeholder={t("dnsLogs.searchPlaceholder")}
            clearLabel={t("collection.searchClear")}
            suggestionsLabel={t("collection.suggestionsLabel")}
            suggestions={suggestionGroups}
            onSelectToken={onSelectToken}
          />
          <span className="text-xs text-hint tabular-nums">
            {t("collection.resultCount", { count: formatNumber(total) })}
          </span>
        </div>
      }
      activeFilters={
        <ActiveFilterBar
          conditions={activeConditions}
          resultSummary={t("collection.resultCount", { count: formatNumber(total) })}
          clearAllLabel={t("collection.clearAll")}
          removeLabel={(label) => t("collection.removeCondition", { label })}
          onRemove={onRemoveCondition}
          onClearAll={onClearAll}
        />
      }
      footer={
        <div
          data-slot="dns-server-pager"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 pt-2.5 pb-1 text-xs sm:px-5 lg:px-6"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-hint tabular-nums">
            <span>
              {total > 0
                ? t("dnsLogs.table.pageSummary", { from: page.from, to: page.to, total: formatNumber(total) })
                : t("dnsLogs.table.pageEmpty")}
            </span>
            {page.truncated ? (
              <span>
                {`· ${t("dnsLogs.table.offsetCapped", { max: formatNumber(page.maxReachableItems) })}`}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {pageCount > 1 ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const target = Number(new FormData(form).get("page"));
                  if (!Number.isInteger(target) || target < 1 || target > pageCount) return;
                  onChangeOffset((target - 1) * pageSize);
                  form.reset();
                }}
              >
                <Input
                  className="w-17"
                  name="page"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={pageCount}
                  required
                  aria-label={t("dnsLogs.table.jumpPage", { total: pageCount })}
                  placeholder={String(currentPage)}
                />
                <span aria-hidden="true" className="text-muted tabular-nums">{`/ ${formatNumber(pageCount)}`}</span>
                <Button type="submit" variant="secondary" size="xs" disabled={isFetching}>
                  {t("dnsLogs.table.jumpGo")}
                </Button>
              </form>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!page.hasPrev || isFetching}
              onClick={() => onChangeOffset(page.prevOffset)}
            >
              <ChevronLeft className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              {t("dnsLogs.table.prevPage")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!page.hasNext || isFetching}
              onClick={() => onChangeOffset(page.nextOffset)}
            >
              {t("dnsLogs.table.nextPage")}
              <ChevronRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </Button>
          </div>
        </div>
      }
    >
      <div
        onFocusCapture={(event) => {
          if (!isDesktop && event.target.matches("button[data-row-id]")) {
            onRowFocusLockChange(event.target.matches(":focus-visible"));
          }
        }}
        onBlurCapture={(event) => {
          if (!isDesktop && event.target.matches("button[data-row-id]")) {
            onRowFocusLockChange(false);
          }
        }}
      >
        {isLoading ? (
          <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
        ) : isError ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-xs text-muted">
            <p className="font-medium text-ink">{t("dnsLogs.loadErrorTitle")}</p>
            <p>{t("dnsLogs.loadErrorDesc")}</p>
            <Button type="button" variant="secondary" size="xs" onClick={onRetry}>
              {t("common.retry")}
            </Button>
          </div>
        ) : indexedRows.length === 0 ? (
          <EmptyResult
            kind={activeConditions.length > 0 ? "filtered" : "empty"}
            title={t(activeConditions.length > 0 ? "dnsLogs.table.emptyFiltered" : "dnsLogs.table.empty")}
            clearAllLabel={t("collection.clearAllFilters")}
            onClearAll={activeConditions.length > 0 ? onClearAll : undefined}
          />
        ) : isDesktop ? (
          <DataTable
            columns={columns}
            rows={indexedRows}
            getRowId={(r) => r.rowId}
            sort={sortSpec}
            onToggleSort={onToggleSort}
            onFocusLockChange={onRowFocusLockChange}
            onRowActivate={(r) => onSelectRow(r.item)}
            onRowClick={(r) => onSelectRow(r.item)}
          />
        ) : (
          <DataList
            rows={indexedRows}
            getRowId={(r) => r.rowId}
            renderItem={({ item, rowId }) => {
              const slow = item.durationMs >= SLOW_QUERY_THRESHOLD_MS;
              return (
                <button
                  type="button"
                  data-row-id={rowId}
                  onClick={() => onSelectRow(item)}
                  className="flex w-full cursor-pointer flex-col gap-1.5 text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 text-xs font-medium">
                      <TruncateMiddle value={item.domain} maxLen={28} mono tone="ink" />
                    </span>
                    <span
                      className={cn(
                        "shrink-0 font-mono text-xs tabular-nums",
                        slow ? "font-semibold text-warn" : "text-muted",
                      )}
                    >
                      {formatLatency(item.durationMs)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5">
                      <DnsTableOutcome outcome={item.outcome} label={t(`dnsLogs.outcomes.${item.outcome}`)} />
                      <span className="font-mono text-[0.6875rem] text-muted">{item.queryType}</span>
                    </span>
                    <span className="truncate font-mono text-[0.6875rem] text-hint">
                      {`${item.client} · ${formatLogTime(item.timestampMs, i18n.language)}`}
                    </span>
                  </div>
                </button>
              );
            }}
          />
        )}
      </div>
    </DataView>
  );
}
