import type { TFunction } from "i18next";
import { Search, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import type { DataTableColumn } from "@/components/ui/data-view/table";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { MetricValue } from "@/components/ui/metric-value";
import { SelectMenu } from "@/components/ui/select-menu";
import { formatCompactBytes } from "@/lib/utils";
import { formatDurationText, formatProtoLabel } from "./ConnectionDetailModal";
import { formatEndpoint, type FlowDisplayMeta, type HistoryConnectionRow, type HistoryFilterDraft } from "./model";

const COMPACT_INPUT_CLASS =
  "h-8 min-w-0 rounded-control border border-hairline bg-surface-subtle/60 px-2.5 text-xs text-ink outline-none transition-colors placeholder:text-hint hover:border-muted/35 focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/15";

export function formatHistoryTime(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "--";
  return new Date(ms).toLocaleTimeString(locale, { hour12: false });
}

export function buildHistoryConnectionColumns(
  t: TFunction,
  locale: string,
): DataTableColumn<HistoryConnectionRow>[] {
  return [
    {
      id: "time",
      label: t("connections.history.colTime"),
      sortKey: "time",
      priority: 1,
      renderCell: (row) => (
        <span className="font-mono text-xs text-muted">{formatHistoryTime(row.lastReportTime, locale)}</span>
      ),
    },
    {
      id: "source",
      label: t("connections.history.colSource"),
      priority: 0,
      renderCell: (row) => {
        const ep = formatEndpoint(row.srcIp, row.srcPort, row.l4Proto);
        return (
          <div className="min-w-0 max-w-[15rem]">
            <CopyChip
              value={ep}
              display={ep}
              size="sm"
              copyLabel={t("collection.copyValue", { value: ep })}
              copiedLabel={t("collection.copied")}
            />
            {row.srcDeviceName ? (
              <p className="truncate pl-1 text-[0.6875rem] text-hint">{row.srcDeviceName}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "destination",
      label: t("connections.history.colDestination"),
      sortKey: "port",
      priority: 0,
      renderCell: (row) => {
        const ep = formatEndpoint(row.dstIp, row.dstPort, row.l4Proto);
        return (
          <div className="min-w-0 max-w-[15rem]">
            <CopyChip
              value={ep}
              display={ep}
              size="sm"
              copyLabel={t("collection.copyValue", { value: ep })}
              copiedLabel={t("collection.copied")}
            />
          </div>
        );
      },
    },
    {
      id: "proto",
      label: t("connections.history.colProto"),
      priority: 2,
      renderCell: (row) => (
        <Badge variant={row.l4Proto === 6 ? "accent" : "neutral"} size="sm">
          {formatProtoLabel(t, row.l4Proto)}
        </Badge>
      ),
    },
    {
      id: "flow",
      label: t("connections.history.colFlow"),
      priority: 2,
      renderCell: (row) => (
        <FlowChip label={row.flowLabel} color={row.flowColor} muted={row.flowId === 0} />
      ),
    },
    {
      id: "download",
      label: t("connections.history.colDownload"),
      align: "right",
      sortKey: "ingress",
      priority: 0,
      renderCell: (row) => {
        const dl = formatCompactBytes(row.ingressBytes);
        return <MetricValue value={dl.value} unit={dl.unit} weight="semibold" />;
      },
    },
    {
      id: "upload",
      label: t("connections.history.colUpload"),
      align: "right",
      sortKey: "egress",
      priority: 1,
      renderCell: (row) => {
        const ul = formatCompactBytes(row.egressBytes);
        return <MetricValue value={ul.value} unit={ul.unit} tone="muted" />;
      },
    },
    {
      id: "duration",
      label: t("connections.history.colDuration"),
      align: "right",
      sortKey: "duration",
      priority: 3,
      renderCell: (row) => (
        <span className="text-xs whitespace-nowrap text-muted">{formatDurationText(t, row.durationMs)}</span>
      ),
    },
    {
      id: "status",
      label: t("connections.history.colStatus"),
      align: "right",
      priority: 3,
      renderCell: (row) => (
        <Badge variant={row.status === "active" ? "healthy" : "neutral"} size="sm" dot={row.status === "active"}>
          {t(`connections.status.${row.status}`)}
        </Badge>
      ),
    },
  ];
}

interface HistoryFilterBarProps {
  t: TFunction;
  isDesktop: boolean;
  draft: HistoryFilterDraft;
  activeCount: number;
  flows: ReadonlyMap<number, FlowDisplayMeta>;
  drawerOpen: boolean;
  onDrawerOpenChange: (open: boolean) => void;
  onDraftChange: (updater: (prev: HistoryFilterDraft) => HistoryFilterDraft) => void;
  onApply: (event?: React.FormEvent) => void;
  onImmediateChange: (next: HistoryFilterDraft) => void;
  onReset: () => void;
}

export function HistoryFilterBar({
  t,
  isDesktop,
  draft,
  activeCount,
  flows,
  drawerOpen,
  onDrawerOpenChange,
  onDraftChange,
  onApply,
  onImmediateChange,
  onReset,
}: HistoryFilterBarProps) {
  const protoOptions = [
    { value: "", label: t("connections.history.protoAll") },
    { value: "6", label: t("connections.proto.tcp") },
    { value: "17", label: t("connections.proto.udp") },
    { value: "1", label: t("connections.proto.icmp") },
    { value: "58", label: t("connections.proto.icmpv6") },
  ];

  const flowOptions = [
    { value: "", label: t("connections.history.flowAll") },
    ...[...flows.values()]
      .sort((a, b) => a.flowId - b.flowId)
      .map((flow) => ({ value: String(flow.flowId), label: flow.label, meta: `#${flow.flowId}` })),
  ];

  const statusOptions = [
    { value: "", label: t("connections.history.statusAll") },
    { value: "active", label: t("connections.status.active") },
    { value: "disabled", label: t("connections.status.disabled") },
  ];

  if (isDesktop) {
    return (
      <form onSubmit={onApply} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={draft.srcIp}
          onChange={(e) => onDraftChange((prev) => ({ ...prev, srcIp: e.target.value }))}
          placeholder={t("connections.history.srcIpPlaceholder")}
          aria-label={t("connections.history.filterSrcIp")}
          className={`${COMPACT_INPUT_CLASS} w-36 font-mono`}
        />
        <input
          type="text"
          value={draft.dstIp}
          onChange={(e) => onDraftChange((prev) => ({ ...prev, dstIp: e.target.value }))}
          placeholder={t("connections.history.dstIpPlaceholder")}
          aria-label={t("connections.history.filterDstIp")}
          className={`${COMPACT_INPUT_CLASS} w-36 font-mono`}
        />
        <input
          type="text"
          inputMode="numeric"
          value={draft.srcPort}
          onChange={(e) => onDraftChange((prev) => ({ ...prev, srcPort: e.target.value }))}
          placeholder={t("connections.history.srcPortPlaceholder")}
          aria-label={t("connections.history.filterSrcPort")}
          className={`${COMPACT_INPUT_CLASS} w-22 font-mono`}
        />
        <input
          type="text"
          inputMode="numeric"
          value={draft.dstPort}
          onChange={(e) => onDraftChange((prev) => ({ ...prev, dstPort: e.target.value }))}
          placeholder={t("connections.history.dstPortPlaceholder")}
          aria-label={t("connections.history.filterDstPort")}
          className={`${COMPACT_INPUT_CLASS} w-22 font-mono`}
        />
        <SelectMenu
          label={t("connections.history.filterProto")}
          value={draft.proto}
          options={protoOptions}
          onChange={(val) => onImmediateChange({ ...draft, proto: val })}
        />
        <SelectMenu
          label={t("connections.history.filterFlow")}
          value={draft.flowId}
          options={flowOptions}
          onChange={(val) => onImmediateChange({ ...draft, flowId: val })}
        />
        <SelectMenu
          label={t("connections.history.filterStatus")}
          value={draft.status}
          options={statusOptions}
          onChange={(val) => onImmediateChange({ ...draft, status: val })}
        />
        <Button type="submit" variant="primary" size="sm" data-action="query-history">
          <Search className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          {t("connections.history.applyFilters")}
        </Button>
      </form>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <form onSubmit={onApply} className="flex min-w-0 flex-1 items-center gap-1.5">
        <input
          type="text"
          value={draft.srcIp}
          onChange={(e) => onDraftChange((prev) => ({ ...prev, srcIp: e.target.value }))}
          placeholder={t("connections.history.srcIpPlaceholder")}
          aria-label={t("connections.history.filterSrcIp")}
          className={`${COMPACT_INPUT_CLASS} flex-1 font-mono`}
        />
        <Button type="submit" variant="primary" size="sm">
          {t("connections.history.applyFilters")}
        </Button>
      </form>
      <Button
        type="button"
        variant={activeCount > 0 ? "subtle" : "secondary"}
        size="sm"
        onClick={() => onDrawerOpenChange(true)}
      >
        <SlidersHorizontal className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        {t("connections.history.moreFilters")}
      </Button>

      <ResponsiveDrawer
        open={drawerOpen}
        onOpenChange={onDrawerOpenChange}
        title={t("collection.mobileDrawerTitle")}
        closeLabel={t("collection.mobileDrawerClose")}
        footer={
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onReset}>
              {t("connections.history.resetFilters")}
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={() => onApply()}>
              {t("connections.history.applyFilters")}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          <input
            type="text"
            value={draft.srcIp}
            onChange={(e) => onDraftChange((prev) => ({ ...prev, srcIp: e.target.value }))}
            placeholder={t("connections.history.srcIpPlaceholder")}
            aria-label={t("connections.history.filterSrcIp")}
            className={`${COMPACT_INPUT_CLASS} w-full font-mono`}
          />
          <input
            type="text"
            value={draft.dstIp}
            onChange={(e) => onDraftChange((prev) => ({ ...prev, dstIp: e.target.value }))}
            placeholder={t("connections.history.dstIpPlaceholder")}
            aria-label={t("connections.history.filterDstIp")}
            className={`${COMPACT_INPUT_CLASS} w-full font-mono`}
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={draft.srcPort}
              onChange={(e) => onDraftChange((prev) => ({ ...prev, srcPort: e.target.value }))}
              placeholder={t("connections.history.srcPortPlaceholder")}
              aria-label={t("connections.history.filterSrcPort")}
              className={`${COMPACT_INPUT_CLASS} w-full font-mono`}
            />
            <input
              type="text"
              inputMode="numeric"
              value={draft.dstPort}
              onChange={(e) => onDraftChange((prev) => ({ ...prev, dstPort: e.target.value }))}
              placeholder={t("connections.history.dstPortPlaceholder")}
              aria-label={t("connections.history.filterDstPort")}
              className={`${COMPACT_INPUT_CLASS} w-full font-mono`}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <SelectMenu
              label={t("connections.history.filterProto")}
              value={draft.proto}
              options={protoOptions}
              onChange={(val) => onDraftChange((prev) => ({ ...prev, proto: val }))}
            />
            <SelectMenu
              label={t("connections.history.filterFlow")}
              value={draft.flowId}
              options={flowOptions}
              onChange={(val) => onDraftChange((prev) => ({ ...prev, flowId: val }))}
            />
            <SelectMenu
              label={t("connections.history.filterStatus")}
              value={draft.status}
              options={statusOptions}
              onChange={(val) => onDraftChange((prev) => ({ ...prev, status: val }))}
            />
          </div>
        </div>
      </ResponsiveDrawer>
    </div>
  );
}
