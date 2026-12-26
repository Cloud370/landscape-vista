import {
  AlertTriangle,
  Globe,
  Grid2x2,
  Info,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import type {
  Ipv6PdMatrixReport,
  Ipv6PdSlotCell,
  WanPdDelegationMatrix,
} from "./ipv6-prefix-model";

interface Ipv6PdMatrixViewProps {
  report: Ipv6PdMatrixReport;
  onSelectLan: (networkId: string) => void;
  onSelectWan: (wanLinkId: string) => void;
}

function formatLifetimeSeconds(secs: number | null): string {
  if (secs === null || !Number.isFinite(secs)) return "--";
  if (secs >= 3600) {
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  if (secs >= 60) return `${Math.floor(secs / 60)}m`;
  return `${secs}s`;
}

function slotTooltipContent(
  slot: Ipv6PdSlotCell,
  t: ReturnType<typeof useTranslation>["t"],
): string {
  if (slot.status === "observed" && slot.observedLans.length > 0) {
    const lans = slot.observedLans
      .map((l) => t("networkTopology.pdMatrix.observedByLan", { name: l.lanName, iface: l.ifaceName ?? "" }))
      .join(" · ");
    return `${slot.cidr} · ${lans}`;
  }
  return `${slot.cidr} · ${t("networkTopology.pdMatrix.unobservedLabel")} · ${t("networkTopology.pdMatrix.unobservedHint")}`;
}

function PrefixMatrix({ delegation, onSelectLan }: {
  delegation: WanPdDelegationMatrix;
  onSelectLan: (networkId: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <div data-slot="pd-prefix-matrix" className="grid gap-1"
      style={{ gridTemplateColumns: `repeat(${delegation.cols}, minmax(0, 1fr))` }}>
      {delegation.slots.map((slot) => {
        const lan = slot.observedLans[0];
        return (
          <Tooltip key={slot.index} content={slotTooltipContent(slot, t)}>
            {lan ? (
              <button type="button" data-slot="pd-cell" data-cell-status="observed"
                aria-label={t("networkTopology.pdMatrix.clickToInspectLan", { name: lan.lanName })}
                onClick={() => onSelectLan(lan.networkId)}
                className="flex h-6 min-w-0 cursor-pointer items-center justify-center rounded-sm border border-accent bg-accent font-mono text-[0.625rem] font-semibold text-on-accent outline-accent focus-visible:outline-2 focus-visible:outline-offset-2">
                {slot.hexId}
              </button>
            ) : (
              <span data-slot="pd-cell" data-cell-status="unobserved"
                className="flex h-6 min-w-0 items-center justify-center rounded-sm border border-hairline bg-surface-subtle font-mono text-[0.625rem] text-muted">
                {slot.hexId}
              </span>
            )}
          </Tooltip>
        );
      })}
    </div>
  );
}

function DelegationCard({
  delegation,
  onSelectLan,
  onSelectWan,
}: {
  delegation: WanPdDelegationMatrix;
  onSelectLan: (networkId: string) => void;
  onSelectWan: (wanLinkId: string) => void;
}) {
  const { t } = useTranslation();
  const hasMismatch = delegation.meetsExpectedPdLen === false;

  return (
    <article
      data-slot="pd-delegation-card"
      data-pd-layout={delegation.layout}
      className="@container/pd rounded-card border border-hairline bg-surface"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectWan(delegation.wanLinkId)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-ink transition-colors hover:text-accent"
            >
              <Globe className="size-4 shrink-0 text-download" strokeWidth={1.7} aria-hidden="true" />
              <span>{delegation.wanName}</span>
            </button>
            <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-xs font-semibold text-ink tabular-nums">
              {delegation.prefix.canonical}
            </span>
            <StatusDot
              size="sm"
              tone={
                delegation.wanState === "online" || delegation.wanState === "running"
                  ? "healthy"
                  : delegation.wanState === "degraded"
                    ? "warn"
                    : "danger"
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted tabular-nums">
            <span className="font-mono">{delegation.wanIfaceName}</span>
            {delegation.preferredLifetime !== null || delegation.validLifetime !== null ? (
              <span className="text-hint">
                {t("networkTopology.pdMatrix.lifetimeMeta", {
                  preferred: formatLifetimeSeconds(delegation.preferredLifetime),
                  valid: formatLifetimeSeconds(delegation.validLifetime),
                })}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasMismatch && delegation.expectedPdLen !== null ? (
            <Badge variant="warn" size="sm">
              <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>
                {t("networkTopology.pdMatrix.mismatchBadge", {
                  expected: delegation.expectedPdLen,
                  actual: delegation.prefix.prefixLen,
                })}
              </span>
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="grid items-start gap-3 p-3 @min-[34rem]/pd:grid-cols-[minmax(0,1fr)_minmax(11rem,28%)] sm:p-4">
        {delegation.slots.length > 0 ? (
          <PrefixMatrix delegation={delegation} onSelectLan={onSelectLan} />
        ) : (
          <p className="text-xs text-muted">
            {t("networkTopology.pdMatrix.summaryCapacity", {
              len: delegation.prefix.prefixLen, count: delegation.totalSlots64.toString(),
            })}
          </p>
        )}
        <div data-slot="pd-observed-subnets" className="min-w-0 space-y-1">
          <h3 className="text-xs font-semibold text-ink">{t("networkTopology.pdMatrix.observedSummary", {
            observed: delegation.observedSlotCount, total: delegation.totalSlots64.toString(),
          })}</h3>
          {delegation.observedSubnets.length ? (
            <ul className="divide-y divide-hairline">
              {delegation.observedSubnets.map((subnet) => (
                <li key={`${subnet.networkId}:${subnet.cidr}`}>
                  <button type="button" onClick={() => onSelectLan(subnet.networkId)}
                    className="grid w-full min-w-0 cursor-pointer gap-0.5 py-1.5 text-left text-xs text-ink outline-accent hover:text-accent focus-visible:outline-2">
                    <span className="font-medium">{subnet.lanName}</span>
                    <span className="font-mono text-[0.6875rem] text-muted [overflow-wrap:anywhere]">{subnet.cidr}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted">{t("networkTopology.pdMatrix.unobservedHint")}</p>}
        </div>
      </div>
    </article>
  );
}

export function Ipv6PdMatrixView({
  report,
  onSelectLan,
  onSelectWan,
}: Ipv6PdMatrixViewProps) {
  const { t } = useTranslation();

  return (
    <section data-slot="ipv6-pd-matrix-view" className="space-y-4">
      {/* Header & Honest Legend */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-card border border-hairline bg-surface px-4 py-3 shadow-card sm:px-5">
        <div className="min-w-0 space-y-0.5">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Grid2x2 className="size-4 shrink-0 text-accent" strokeWidth={1.7} aria-hidden="true" />
            <GuideHoverCard
              topic="ipv6PdMatrix"
              facts={[
                { label: t("networkTopology.modes.ipv6Pd"), value: report.totalActiveDelegations },
                { label: t("networkTopology.pdMatrix.legendObserved"), value: report.observedLanSubnetCount },
              ]}
            >
              {t("networkTopology.pdMatrix.title")}
            </GuideHoverCard>
          </h2>
          <p className="text-xs text-muted">{t("networkTopology.pdMatrix.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] border border-accent bg-accent" aria-hidden="true" />
            <span>{t("networkTopology.pdMatrix.legendObserved")}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-[2px] border border-hairline bg-surface-subtle"
              aria-hidden="true"
            />
            <span>{t("networkTopology.pdMatrix.legendUnobserved")}</span>
          </span>
        </div>
      </div>

      {/* Active Delegations or Honest Empty State */}
      {report.delegations.length === 0 ? (
        <div className="flex flex-col items-center gap-2.5 rounded-card border border-hairline bg-surface px-6 py-12 text-center shadow-card">
          <div className="flex size-10 items-center justify-center rounded-control border border-hairline bg-surface-subtle text-muted">
            <Grid2x2 className="size-5" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-ink">
            {t("networkTopology.pdMatrix.emptyTitle")}
          </h3>
          <p className="max-w-lg text-xs leading-relaxed text-muted">
            {t("networkTopology.pdMatrix.emptyDesc")}
          </p>
          {report.pendingWanNames.length > 0 ? (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-control bg-surface-subtle px-3 py-1.5 text-xs text-muted">
              <Info className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>
                {t("networkTopology.pdMatrix.pendingWans", {
                  list: report.pendingWanNames.join(", "),
                })}
              </span>
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {report.delegations.map((delegation) => (
            <DelegationCard
              key={delegation.wanLinkId}
              delegation={delegation}
              onSelectLan={onSelectLan}
              onSelectWan={onSelectWan}
            />
          ))}
        </div>
      )}

      {/* Unmatched LAN IPv6 Prefixes (e.g., ULA or Static) */}
      {report.unmatchedLanSubnets.length > 0 ? (
        <div className="rounded-card border border-hairline bg-surface p-4 shadow-card sm:px-5">
          <h3 className="text-xs font-semibold text-ink">
            {t("networkTopology.pdMatrix.unmatchedTitle")}
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            {t("networkTopology.pdMatrix.unmatchedDesc")}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {report.unmatchedLanSubnets.map((subnet) => (
              <button
                key={`${subnet.networkId}:${subnet.cidr}`}
                type="button"
                onClick={() => onSelectLan(subnet.networkId)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-hairline bg-surface-subtle px-2.5 py-1.5 text-xs transition-colors hover:border-accent/50"
              >
                <span className="font-medium text-ink">{subnet.lanName}</span>
                <span className="font-mono text-[11px] text-muted">{subnet.cidr}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
