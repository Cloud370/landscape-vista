import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  Globe,
  Pencil,
  Plus,
  Router,
  ShieldBan,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { SourceChip } from "./DnsBadges";
import {
  flowColorForId,
  type DnsDynamicState,
  type DnsRedirectVerdict,
  type DnsStaticRedirectView,
} from "./dns-workbench-model";

interface DnsRedirectsStageProps {
  staticRedirects: readonly DnsStaticRedirectView[];
  dynamicState: DnsDynamicState;
  probedRedirectId: string | null;
  probedDynamicSourceId: string | null;
  togglingRedirectId: string | null;
  onToggleRedirect: (redirect: DnsStaticRedirectView) => void;
  onAddRedirect: () => void;
  onEditRedirect: (redirect: DnsStaticRedirectView) => void;
  onDeleteRedirect: (redirect: DnsStaticRedirectView) => void;
}

function RedirectVerdictBlock({
  verdict,
  ips,
}: {
  verdict: DnsRedirectVerdict;
  ips: readonly string[];
}) {
  const { t } = useTranslation();

  if (verdict === "block") {
    return (
      <span
        data-slot="dns-redirect-verdict"
        data-verdict="block"
        className="inline-flex items-center gap-1.5 rounded-control border border-dns-block/25 bg-dns-block/10 px-2.5 py-1 text-xs font-medium text-dns-block"
      >
        <ShieldBan className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
        <span>{t("networkDns.redirects.verdictBlock")}</span>
      </span>
    );
  }

  if (verdict === "local") {
    return (
      <span
        data-slot="dns-redirect-verdict"
        data-verdict="local"
        className="inline-flex items-center gap-1.5 rounded-control border border-accent/25 bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent"
      >
        <Router className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span>{t("networkDns.redirects.verdictLocal")}</span>
      </span>
    );
  }

  return (
    <div
      data-slot="dns-redirect-verdict"
      data-verdict="static"
      className="flex flex-wrap items-center gap-1.5"
    >
      {ips.map((ip) => (
        <span
          key={ip}
          className="inline-flex items-center rounded-badge border border-healthy/25 bg-healthy-soft px-2 py-0.5 font-mono text-[0.6875rem] font-medium text-healthy"
        >
          {ip}
        </span>
      ))}
    </div>
  );
}

export function DnsRedirectsStage({
  staticRedirects,
  dynamicState,
  probedRedirectId,
  probedDynamicSourceId,
  togglingRedirectId,
  onToggleRedirect,
  onAddRedirect,
  onEditRedirect,
  onDeleteRedirect,
}: DnsRedirectsStageProps) {
  const { t } = useTranslation();

  return (
    <div data-slot="dns-redirects-stage" className="divide-y divide-hairline">
      {/* Section 1: Static Redirects */}
      <section aria-label={t("networkDns.redirects.staticTitle")}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-2.5 sm:px-5 lg:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 className="text-[0.8125rem] font-semibold text-ink">
              <GuideHoverCard
                topic="dnsRedirects"
                facts={[
                  {
                    label: t("networkDns.kpi.staticRedirects"),
                    value: staticRedirects.length,
                  },
                  {
                    label: t("networkDns.redirects.dynamicTitle"),
                    value:
                      dynamicState.status === "unavailable"
                        ? t("networkDns.redirects.dynamicUnavailableBadge")
                        : dynamicState.totalRecords,
                  },
                ]}
              >
                {t("networkDns.redirects.staticTitle")}
              </GuideHoverCard>
            </h2>
            <span className="text-xs text-hint">{t("networkDns.redirects.staticHint")}</span>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-action="add-dns-redirect"
            onClick={onAddRedirect}
          >
            <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            <span>{t("networkDns.redirects.addRedirect")}</span>
          </Button>
        </div>

        {staticRedirects.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 px-5 py-10 text-center">
            <Globe className="size-5 text-hint" strokeWidth={1.6} aria-hidden="true" />
            <p className="text-sm font-medium text-ink">
              {t("networkDns.redirects.emptyTitle")}
            </p>
            <p className="max-w-md text-xs leading-relaxed text-muted">
              {t("networkDns.redirects.emptyDesc")}
            </p>
            <Button type="button" variant="primary" size="xs" onClick={onAddRedirect}>
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkDns.redirects.addRedirect")}</span>
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-hairline">
            {staticRedirects.map((item) => {
              const isProbed = probedRedirectId === item.id;
              const isToggling = togglingRedirectId === item.id;

              return (
                <li
                  key={item.id}
                  data-slot="dns-redirect-row"
                  data-redirect-id={item.id}
                  data-verdict={item.verdict}
                  data-probed={isProbed ? "true" : undefined}
                  className={cn(
                    "flex flex-col gap-3 px-4 py-3 transition-colors sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-6",
                    isProbed
                      ? "bg-accent-soft/60 border-l-2 border-l-accent"
                      : "hover:bg-surface-subtle/45",
                    !item.config.enable && !isProbed && "opacity-65 hover:opacity-95",
                  )}
                >
                  {/* Left: Toggle + Remark + Match Sources */}
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <Tooltip
                      content={t(
                        item.config.enable
                          ? "networkDns.redirects.toggleDisable"
                          : "networkDns.redirects.toggleEnable",
                      )}
                    >
                      <button
                        type="button"
                        data-action="toggle-redirect-enable"
                        aria-pressed={item.config.enable}
                        aria-label={t(
                          item.config.enable
                            ? "networkDns.redirects.toggleDisable"
                            : "networkDns.redirects.toggleEnable",
                        )}
                        disabled={isToggling}
                        onClick={() => onToggleRedirect(item)}
                        className="mt-0.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded-full border border-hairline bg-surface transition-colors hover:border-accent/50 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
                      >
                        <StatusDot
                          tone={item.config.enable ? "healthy" : "hint"}
                          size="sm"
                          hollow={!item.config.enable}
                        />
                      </button>
                    </Tooltip>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-ink">
                          {item.displayName}
                        </span>
                        {isProbed ? (
                          <Badge variant="accent" size="sm">
                            {t("networkDns.probe.matchedBadge")}
                          </Badge>
                        ) : null}
                        {!item.config.enable ? (
                          <Badge variant="neutral" size="sm">
                            {t("networkDns.pipeline.disabledBadge")}
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.config.match_rules.map((src, sIdx) => (
                          <SourceChip key={sIdx} source={src} />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Center-to-Right Directional Bridge: Arrow -> Verdict + Scope + Meta + Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pl-8 lg:justify-end lg:pl-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ArrowRight
                        className="size-3.5 shrink-0 text-hint"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                      <RedirectVerdictBlock
                        verdict={item.verdict}
                        ips={item.config.result_info}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Scope Badge: Global vs Per-Flow */}
                      {item.global ? (
                        <Badge variant="neutral" size="sm">
                          {t("networkDns.redirects.scopeGlobal")}
                        </Badge>
                      ) : (
                        item.applyFlows.map((fid) => (
                          <span
                            key={fid}
                            className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink"
                          >
                            <span
                              aria-hidden="true"
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: flowColorForId(fid) }}
                            />
                            <span>{t("networkDns.redirects.scopeFlow", { id: fid })}</span>
                          </span>
                        ))
                      )}

                      {/* block_metadata_queries Indicator */}
                      <Tooltip
                        content={t(
                          item.blockMetadata
                            ? "networkDns.redirects.metaInterceptTip"
                            : "networkDns.redirects.metaPassthroughTip",
                        )}
                      >
                        <span
                          data-slot="dns-meta-indicator"
                          className={cn(
                            "inline-flex shrink-0 items-center rounded-badge border px-1.5 py-0.5 text-[0.6875rem] leading-tight font-medium whitespace-nowrap",
                            item.blockMetadata
                              ? "border-hairline bg-surface-subtle text-hint"
                              : "border-warn/25 bg-warn-soft text-warn",
                          )}
                        >
                          {t(
                            item.blockMetadata
                              ? "networkDns.redirects.metaIntercept"
                              : "networkDns.redirects.metaPassthrough",
                          )}
                        </span>
                      </Tooltip>

                      {/* Edit & Delete */}
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Tooltip content={t("networkDns.redirects.editRedirect")}>
                          <button
                            type="button"
                            data-action="edit-dns-redirect"
                            aria-label={t("networkDns.redirects.editRedirect")}
                            onClick={() => onEditRedirect(item)}
                            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-control text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                          >
                            <Pencil className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                          </button>
                        </Tooltip>

                        <ConfirmDialog
                          trigger={
                            <button
                              type="button"
                              data-action="delete-dns-redirect"
                              aria-label={t("networkDns.redirects.deleteRedirect")}
                              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-control text-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
                            >
                              <Trash2 className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                            </button>
                          }
                          title={t("networkDns.redirects.deleteConfirmTitle")}
                          description={t("networkDns.redirects.deleteConfirmDesc", {
                            name: item.displayName,
                          })}
                          confirmLabel={t("networkDns.redirects.deleteConfirmAction")}
                          onConfirm={() => onDeleteRedirect(item)}
                        />
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Section 2: Dynamic Redirects (Honest null vs empty vs batches) */}
      <section aria-label={t("networkDns.redirects.dynamicTitle")} className="bg-surface-subtle/20">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-2.5 sm:px-5 lg:px-6">
          <div className="flex items-center gap-2">
            <Cpu className="size-3.5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold text-ink">
              {t("networkDns.redirects.dynamicTitle")}
            </h2>
            {dynamicState.status === "unavailable" ? (
              <Badge variant="warn" size="sm">
                {t("networkDns.redirects.dynamicUnavailableBadge")}
              </Badge>
            ) : (
              <Badge variant="neutral" size="sm">
                {t("networkDns.redirects.dynamicReadOnlyBadge")}
              </Badge>
            )}
          </div>
        </div>

        {dynamicState.status === "unavailable" ? (
          <div
            data-slot="dns-dynamic-unavailable"
            role="status"
            className="flex items-start gap-2.5 px-4 py-4 sm:px-5 lg:px-6"
          >
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-warn"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-medium text-ink">
                {t("networkDns.redirects.dynamicUnavailableTitle")}
              </p>
              <p className="max-w-2xl text-xs leading-relaxed text-muted">
                {t("networkDns.redirects.dynamicUnavailableDesc")}
              </p>
            </div>
          </div>
        ) : dynamicState.status === "empty" ? (
          <div
            data-slot="dns-dynamic-empty"
            className="px-4 py-5 text-xs text-muted sm:px-5 lg:px-6"
          >
            <p className="font-medium text-ink">{t("networkDns.redirects.dynamicEmptyTitle")}</p>
            <p className="mt-0.5 text-muted">{t("networkDns.redirects.dynamicEmptyDesc")}</p>
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {dynamicState.batches.map((batch) => {
              const isProbed = probedDynamicSourceId === batch.sourceId;
              return (
                <div
                  key={`${batch.sourceId}-${batch.flowId ?? "global"}`}
                  data-slot="dns-dynamic-batch"
                  className={cn(
                    "space-y-2 px-4 py-3 sm:px-5 lg:px-6",
                    isProbed && "bg-accent-soft/50 border-l-2 border-l-accent",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-ink">
                      {t("networkDns.redirects.dynamicSourceLabel", { source: batch.sourceId })}
                    </span>
                    {batch.global ? (
                      <Badge variant="neutral" size="sm">
                        {t("networkDns.redirects.scopeGlobal")}
                      </Badge>
                    ) : (
                      <Badge variant="neutral" size="sm">
                        {t("networkDns.redirects.scopeFlow", { id: batch.flowId })}
                      </Badge>
                    )}
                    {isProbed ? (
                      <Badge variant="accent" size="sm">
                        {t("networkDns.probe.matchedBadge")}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    {batch.records.map((entry, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-hairline bg-surface px-3 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="neutral" size="sm">
                            {t(
                              entry.record.match_rule.t === "full"
                                ? "networkDns.redirects.dynamicMatchFull"
                                : "networkDns.redirects.dynamicMatchDomain",
                            )}
                          </Badge>
                          <ArrowRight
                            className="size-3.5 text-hint"
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                          <RedirectVerdictBlock
                            verdict={entry.verdict}
                            ips={entry.record.result_info}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 font-mono text-[0.6875rem] text-muted tabular-nums">
                          <span>
                            {t("networkDns.redirects.dynamicTtl", {
                              seconds: entry.record.ttl_secs,
                            })}
                          </span>
                          <span className="font-sans">
                            {t(
                              entry.blockMetadata
                                ? "networkDns.redirects.metaIntercept"
                                : "networkDns.redirects.metaPassthrough",
                            )}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
