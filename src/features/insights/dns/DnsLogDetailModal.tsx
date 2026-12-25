import { Compass, Filter } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import { ModalDialog } from "@/components/ui/dialog";
import { KeyValueRow } from "@/components/ui/key-value-row";
import type { DnsLogItem, DnsOutcome } from "@/lib/api/insights-meta";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import { resolveDomainTrace } from "@/lib/domain/trace";
import { cn, formatLatency } from "@/lib/utils";
import type { FlowDisplayMeta } from "../connections/model";
import { SLOW_QUERY_THRESHOLD_MS } from "./model";

export function DnsOutcomePill({ outcome, label }: { outcome: DnsOutcome; label: string }) {
  const toneClass =
    outcome === "hit"
      ? "border-healthy/20 bg-healthy-soft text-healthy"
      : outcome === "local"
        ? "border-transparent bg-surface-subtle text-ink"
        : outcome === "filter"
          ? "border-warn/25 bg-warn-soft text-warn"
          : outcome === "block"
            ? "border-dns-block/25 bg-dns-block/12 text-dns-block"
            : outcome === "error" || outcome === "nxdomain"
              ? "border-danger/25 bg-danger-soft text-danger"
              : "border-transparent bg-surface-subtle text-muted";

  const dotClass =
    outcome === "hit" || outcome === "local"
      ? "bg-cache"
      : outcome === "filter"
        ? "bg-dns-filter"
        : outcome === "block"
          ? "bg-dns-block"
          : outcome === "error" || outcome === "nxdomain"
            ? "bg-danger"
            : "bg-dns-miss";

  return (
    <span
      data-slot="dns-outcome"
      data-outcome={outcome}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-badge)] border px-1.5 py-0.5 text-xs leading-tight font-medium whitespace-nowrap",
        toneClass,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
      <span>{label}</span>
    </span>
  );
}

interface DnsLogDetailModalProps {
  item: DnsLogItem | null;
  flowMeta: FlowDisplayMeta | null;
  deviceName: string | null;
  overview?: OverviewSnapshot;
  onClose: () => void;
  onFilterByClient: (ip: string) => void;
  onTraceDomain: (domain: string, flowId: number, clientIp: string) => void;
}

function formatFullTimestamp(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "--";
  const d = new Date(ms);
  const msStr = String(d.getMilliseconds()).padStart(3, "0");
  return `${d.toLocaleDateString(locale)} ${d.toLocaleTimeString(locale, { hour12: false })}.${msStr}`;
}

export function DnsLogDetailModal({
  item,
  flowMeta,
  deviceName,
  overview,
  onClose,
  onFilterByClient,
  onTraceDomain,
}: DnsLogDetailModalProps) {
  const { t, i18n } = useTranslation();
  if (!item) return null;

  const isSlow = item.durationMs >= SLOW_QUERY_THRESHOLD_MS;
  const policyMatch = overview ? resolveDomainTrace(item.domain, overview)?.policy ?? null : null;

  return (
    <ModalDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      size="wide"
      closeLabel={t("dnsLogs.detail.close")}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{t("dnsLogs.detail.title")}</span>
          <DnsOutcomePill outcome={item.outcome} label={t(`dnsLogs.outcomes.${item.outcome}`)} />
        </span>
      }
      description={<span className="font-mono text-xs text-muted">{item.domain}</span>}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              onClose();
              onFilterByClient(item.client);
            }}
          >
            <Filter className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            {t("dnsLogs.detail.filterClient")}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-action="trace-dns-domain"
            onClick={() => {
              onClose();
              onTraceDomain(item.domain, item.flowId, item.client);
            }}
          >
            <Compass className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            {t("dnsLogs.detail.traceDomain")}
          </Button>
        </>
      }
    >
      <dl className="divide-y divide-hairline text-xs">
        <KeyValueRow label={t("dnsLogs.detail.domain")} variant="status">
          <CopyChip
            value={item.domain}
            size="sm"
            copyLabel={t("collection.copyValue", { value: item.domain })}
            copiedLabel={t("collection.copied")}
          />
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.client")} variant="status">
          {deviceName ? <span className="font-sans font-medium text-ink">{deviceName}</span> : null}
          <CopyChip
            value={item.client}
            size="sm"
            copyLabel={t("collection.copyValue", { value: item.client })}
            copiedLabel={t("collection.copied")}
          />
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.recordType")} mono>
          {item.queryType}
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.outcome")} variant="status">
          <DnsOutcomePill outcome={item.outcome} label={t(`dnsLogs.outcomes.${item.outcome}`)} />
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.responseCode")} mono>
          {item.responseCode || "--"}
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.latency")}>
          <span className={cn(isSlow && "font-semibold text-warn")}>
            {formatLatency(item.durationMs)}
          </span>
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.flow")} variant="status">
          {flowMeta ? (
            <FlowChip label={flowMeta.label} color={flowMeta.color} muted={flowMeta.flowId === 0} />
          ) : null}
          <span className="font-mono text-hint">{`#${item.flowId}`}</span>
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.timestamp")} mono>
          {formatFullTimestamp(item.timestampMs, i18n.language)}
        </KeyValueRow>

        <KeyValueRow label={t("dnsLogs.detail.answers")}>
          {item.answers.length > 0 ? (
            <div className="flex flex-col items-end gap-1">
              {item.answers.map((ans, idx) => (
                <CopyChip
                  key={`${ans}-${idx}`}
                  value={ans}
                  size="sm"
                  copyLabel={t("collection.copyValue", { value: ans })}
                  copiedLabel={t("collection.copied")}
                />
              ))}
            </div>
          ) : (
            <span className="text-hint">{t("dnsLogs.detail.noAnswers")}</span>
          )}
        </KeyValueRow>

        {policyMatch?.rule || policyMatch?.upstream ? (
          <>
            {policyMatch.rule ? (
              <KeyValueRow label={t("dnsLogs.detail.policyHint")} mono>
                {policyMatch.rule}
              </KeyValueRow>
            ) : null}
            {policyMatch.upstream ? (
              <KeyValueRow label={t("dnsLogs.detail.policyUpstream")} mono>
                {policyMatch.upstream}
              </KeyValueRow>
            ) : null}
          </>
        ) : null}
      </dl>

      {policyMatch?.rule || policyMatch?.upstream ? (
        <p className="mt-3 text-[0.6875rem] leading-relaxed text-hint">
          {t("dnsLogs.detail.policyDisclaimer")}
        </p>
      ) : null}
    </ModalDialog>
  );
}
