import type { TFunction } from "i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import type { DataTableColumn } from "@/components/ui/data-view/table";
import { FormField, Input } from "@/components/ui/input";
import { MetricValue } from "@/components/ui/metric-value";
import { SelectMenu } from "@/components/ui/select-menu";
import { formatCompactBytes } from "@/lib/utils";
import { InsightsFilterAction } from "../InsightsFilters";
import { formatDurationText, formatProtoLabel } from "./ConnectionDetailModal";
import { formatEndpoint, type FlowDisplayMeta, type HistoryConnectionRow, type HistoryFilterDraft } from "./model";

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
      sortKey: "port",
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

export function HistoryFilterBar({ t, draft, flows, onDraftChange, onApply, onReset, onDiscard }: {
  t: TFunction;
  draft: HistoryFilterDraft;
  flows: ReadonlyMap<number, FlowDisplayMeta>;
  onDraftChange: (updater: (previous: HistoryFilterDraft) => HistoryFilterDraft) => void;
  onApply: () => void;
  onReset: () => void;
  onDiscard: () => void;
}) {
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

  const fields = [
    { key: "srcIp", label: t("connections.history.filterSrcIp"), placeholder: t("connections.history.srcIpPlaceholder") },
    { key: "dstIp", label: t("connections.history.filterDstIp"), placeholder: t("connections.history.dstIpPlaceholder") },
    { key: "srcPort", label: t("connections.history.filterSrcPort"), placeholder: t("connections.history.srcPortPlaceholder"), inputMode: "numeric" },
    { key: "dstPort", label: t("connections.history.filterDstPort"), placeholder: t("connections.history.dstPortPlaceholder"), inputMode: "numeric" },
  ] as const;

  return (
    <InsightsFilterAction footer={null} onOpenChange={(open) => { if (!open) onDiscard(); }}>
      {(close) => <form className="grid grid-cols-2 items-start gap-3" onSubmit={(event) => {
        event.preventDefault();
        onApply();
        close();
      }}>
        {fields.map((field) => {
          const id = `history-${field.key}`;
          return (
            <FormField key={id} label={field.label} htmlFor={id}>
              <Input id={id} value={draft[field.key]} placeholder={field.placeholder}
                inputMode={"inputMode" in field ? field.inputMode : undefined}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  onDraftChange((previous) => ({ ...previous, [field.key]: value }));
                }} />
            </FormField>
          );
        })}
        <FormField label={t("connections.history.filterProto")} htmlFor="history-proto">
          <SelectMenu id="history-proto" variant="field" label={t("connections.history.filterProto")}
            value={draft.proto} options={protoOptions}
            onChange={(value) => onDraftChange((previous) => ({ ...previous, proto: value }))} />
        </FormField>
        <FormField label={t("connections.history.filterFlow")} htmlFor="history-flow">
          <SelectMenu id="history-flow" variant="field" label={t("connections.history.filterFlow")}
            value={draft.flowId} options={flowOptions}
            onChange={(value) => onDraftChange((previous) => ({ ...previous, flowId: value }))} />
        </FormField>
        <FormField label={t("connections.history.filterStatus")} htmlFor="history-status">
          <SelectMenu id="history-status" variant="field" label={t("connections.history.filterStatus")}
            value={draft.status} options={statusOptions}
            onChange={(value) => onDraftChange((previous) => ({ ...previous, status: value }))} />
        </FormField>
        <div className="col-span-full flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => { onReset(); close(); }}>
            {t("connections.history.resetFilters")}
          </Button>
          <Button type="submit" size="sm" variant="primary" data-action="query-history">{t("connections.history.applyFilters")}</Button>
        </div>
      </form>}
    </InsightsFilterAction>
  );
}
