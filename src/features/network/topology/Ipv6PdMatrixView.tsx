import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Grid2x2,
  Info,
  Network,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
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

const HEX_DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "A", "B", "C", "D", "E", "F"];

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

function Grid56Matrix({
  delegation,
  onSelectLan,
}: {
  delegation: WanPdDelegationMatrix;
  onSelectLan: (networkId: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="overflow-x-auto pb-1">
      <div className="min-w-[20rem] max-w-[44rem]">
        {/* Column hex headers 0..F */}
        <div className="mb-1 grid grid-cols-[1.5rem_repeat(16,minmax(0,1fr))] gap-1 text-center font-mono text-[10px] text-hint tabular-nums">
          <span aria-hidden="true" />
          {HEX_DIGITS.map((col) => (
            <span key={col}>{col}</span>
          ))}
        </div>

        {/* 16 rows x 16 cols = 256 /64 slots */}
        <div className="space-y-1">
          {HEX_DIGITS.map((rowHex, rowIdx) => (
            <div
              key={rowHex}
              className="grid grid-cols-[1.5rem_repeat(16,minmax(0,1fr))] items-center gap-1"
            >
              <span className="pr-1 text-right font-mono text-[10px] text-hint tabular-nums">
                {rowHex}
              </span>
              {delegation.slots.slice(rowIdx * 16, rowIdx * 16 + 16).map((slot) => {
                const observed = slot.status === "observed";
                const primaryLan = slot.observedLans[0];
                const tip = slotTooltipContent(slot, t);

                if (observed && primaryLan) {
                  return (
                    <Tooltip key={slot.index} content={tip}>
                      <button
                        type="button"
                        data-slot="pd-cell"
                        data-cell-status="observed"
                        aria-label={t("networkTopology.pdMatrix.clickToInspectLan", {
                          name: primaryLan.lanName,
                        })}
                        onClick={() => onSelectLan(primaryLan.networkId)}
                        className="flex aspect-square min-h-5 cursor-pointer items-center justify-center rounded-[3px] border border-accent bg-accent text-[9px] font-semibold text-on-accent transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <span className="font-mono leading-none">{slot.hexId}</span>
                      </button>
                    </Tooltip>
                  );
                }

                return (
                  <Tooltip key={slot.index} content={tip}>
                    <span
                      data-slot="pd-cell"
                      data-cell-status="unobserved"
                      className="flex aspect-square min-h-5 cursor-default items-center justify-center rounded-[3px] border border-hairline/70 bg-surface-subtle/75 font-mono text-[9px] text-hint/70 transition-colors hover:border-muted/50 hover:text-muted"
                    >
                      {slot.hexId}
                    </span>
                  </Tooltip>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Grid60Matrix({
  delegation,
  onSelectLan,
}: {
  delegation: WanPdDelegationMatrix;
  onSelectLan: (networkId: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {delegation.slots.map((slot) => {
        const observed = slot.status === "observed";
        const primaryLan = slot.observedLans[0];
        const tip = slotTooltipContent(slot, t);

        if (observed && primaryLan) {
          return (
            <Tooltip key={slot.index} content={tip}>
              <button
                type="button"
                data-slot="pd-cell"
                data-cell-status="observed"
                onClick={() => onSelectLan(primaryLan.networkId)}
                className="flex min-w-0 cursor-pointer flex-col gap-1 rounded-control border border-accent/45 bg-accent-soft/70 p-2.5 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="rounded-badge bg-accent px-1.5 py-0.5 font-mono text-[10px] font-semibold text-on-accent">
                    {slot.hexId}
                  </span>
                  <span className="truncate text-xs font-semibold text-ink">
                    {primaryLan.lanName}
                  </span>
                </div>
                <span className="truncate font-mono text-[11px] text-muted tabular-nums">
                  {slot.cidr}
                </span>
              </button>
            </Tooltip>
          );
        }

        return (
          <Tooltip key={slot.index} content={tip}>
            <div
              data-slot="pd-cell"
              data-cell-status="unobserved"
              className="flex min-w-0 flex-col gap-1 rounded-control border border-hairline/80 bg-surface-subtle/60 p-2.5 text-left"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="rounded-badge bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-hint">
                  {slot.hexId}
                </span>
                <span className="truncate text-[11px] text-hint">
                  {t("networkTopology.pdMatrix.unobservedLabel")}
                </span>
              </div>
              <span className="truncate font-mono text-[11px] text-hint/85 tabular-nums">
                {slot.cidr}
              </span>
            </div>
          </Tooltip>
        );
      })}
    </div>
  );
}

function Single64Block({
  delegation,
  onSelectLan,
}: {
  delegation: WanPdDelegationMatrix;
  onSelectLan: (networkId: string) => void;
}) {
  const { t } = useTranslation();
  const slot = delegation.slots[0];
  if (!slot) return null;
  const primaryLan = slot.observedLans[0];

  if (slot.status === "observed" && primaryLan) {
    return (
      <button
        type="button"
        data-slot="pd-cell"
        data-cell-status="observed"
        onClick={() => onSelectLan(primaryLan.networkId)}
        className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-control border border-accent/45 bg-accent-soft/65 px-4 py-3 text-left transition-colors hover:border-accent"
      >
        <div className="min-w-0 space-y-0.5">
          <div className="font-mono text-sm font-semibold text-ink">{slot.cidr}</div>
          <div className="text-xs text-muted">
            {t("networkTopology.pdMatrix.observedByLan", {
              name: primaryLan.lanName,
              iface: primaryLan.ifaceName ?? "",
            })}
          </div>
        </div>
        <Badge variant="accent" size="sm">
          {primaryLan.lanName}
        </Badge>
      </button>
    );
  }

  return (
    <div
      data-slot="pd-cell"
      data-cell-status="unobserved"
      className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-hairline bg-surface-subtle/60 px-4 py-3"
    >
      <div className="min-w-0 space-y-0.5">
        <div className="font-mono text-sm font-semibold text-ink">{slot.cidr}</div>
        <div className="text-xs text-hint">{t("networkTopology.pdMatrix.unobservedHint")}</div>
      </div>
      <Badge variant="neutral" size="sm">
        {t("networkTopology.pdMatrix.unobservedLabel")}
      </Badge>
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
  const hasMatch = delegation.meetsExpectedPdLen === true && delegation.expectedPdLen !== null;

  return (
    <article
      data-slot="pd-delegation-card"
      data-pd-layout={delegation.layout}
      className={cn(
        "overflow-hidden rounded-card border bg-surface shadow-card",
        hasMismatch ? "border-warn/50" : "border-hairline",
      )}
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
            {delegation.slots.length > 0 ? (
              <span>
                {t("networkTopology.pdMatrix.observedSummary", {
                  observed: delegation.observedSlotCount,
                  total: delegation.slots.length,
                })}
              </span>
            ) : null}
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
          ) : hasMatch && delegation.expectedPdLen !== null ? (
            <Badge variant="healthy" size="sm">
              <CheckCircle2 className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>
                {t("networkTopology.pdMatrix.expectedMatchBadge", {
                  expected: delegation.expectedPdLen,
                })}
              </span>
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="space-y-3 p-4 sm:p-5">
        {delegation.layout === "grid-16x16" ? (
          <Grid56Matrix delegation={delegation} onSelectLan={onSelectLan} />
        ) : delegation.layout === "grid-4x4" ? (
          <Grid60Matrix delegation={delegation} onSelectLan={onSelectLan} />
        ) : delegation.layout === "single-64" ? (
          <Single64Block delegation={delegation} onSelectLan={onSelectLan} />
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-muted">
              {t("networkTopology.pdMatrix.summaryCapacity", {
                len: delegation.prefix.prefixLen,
                count: delegation.totalSlots64.toString(),
              })}
            </p>
            {delegation.observedSubnets.length === 0 ? (
              <div className="rounded-control border border-hairline bg-surface-subtle/60 px-3.5 py-3 text-xs text-hint">
                {t("networkTopology.pdMatrix.unobservedHint")}
              </div>
            ) : null}
          </div>
        )}

        {/* Observed LAN Subnets list beneath grid for quick click-through */}
        {delegation.observedSubnets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-hairline/75 pt-3">
            {delegation.observedSubnets.map((subnet) => (
              <button
                key={`${subnet.networkId}:${subnet.cidr}`}
                type="button"
                onClick={() => onSelectLan(subnet.networkId)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-accent/30 bg-accent-soft/50 px-2.5 py-1 text-xs transition-colors hover:border-accent"
              >
                <Network className="size-3 shrink-0 text-accent" strokeWidth={1.8} aria-hidden="true" />
                <span className="font-medium text-ink">{subnet.lanName}</span>
                <span className="font-mono text-[11px] text-muted tabular-nums">{subnet.cidr}</span>
              </button>
            ))}
          </div>
        ) : null}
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
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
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
