import { useState } from "react";
import { AlertTriangle, Cpu, Globe, Pencil, Router, ShieldBan, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CellTextList } from "@/components/ui/cells/cell-overflow";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DnsSourcesCell } from "./DnsBadges";
import type { DnsDynamicState, DnsRedirectVerdict, DnsStaticRedirectView } from "./dns-workbench-model";

const redirectGrid = "grid min-w-0 grid-cols-[2rem_minmax(0,1.1fr)_minmax(0,1fr)_3.5rem] items-center gap-x-2 px-3 sm:px-4 @min-[38rem]/redirects:grid-cols-[2rem_minmax(10rem,1.4fr)_minmax(7rem,0.9fr)_minmax(6rem,0.7fr)_3.5rem] @min-[38rem]/redirects:gap-x-3";

interface DnsRedirectsStageProps {
  staticRedirects: readonly DnsStaticRedirectView[];
  dynamicState: DnsDynamicState;
  probedRedirectId: string | null;
  probedDynamicSourceId: string | null;
  busyRedirectIds: ReadonlySet<string>;
  onToggleRedirect: (redirect: DnsStaticRedirectView) => void;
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
        className="inline-flex items-center gap-1.5 text-xs font-medium text-dns-block"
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
        className="inline-flex items-center gap-1.5 text-xs font-medium text-accent"
      >
        <Router className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span>{t("networkDns.redirects.verdictLocal")}</span>
      </span>
    );
  }

  return (
    <div data-slot="dns-redirect-verdict" data-verdict="static" className="min-w-0">
      <CellTextList values={ips} limit={2} lines={1} empty={t("networkDns.redirects.verdictBlock")} />
    </div>
  );
}

export function DnsRedirectsStage({
  staticRedirects,
  dynamicState,
  probedRedirectId,
  probedDynamicSourceId,
  busyRedirectIds,
  onToggleRedirect,
  onEditRedirect,
  onDeleteRedirect,
}: DnsRedirectsStageProps) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = useState<DnsStaticRedirectView | null>(null);


  return (
    <div data-slot="dns-redirects-stage" className="@container/redirects divide-y divide-hairline">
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

          </div>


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

          </div>
        ) : (
          <>
            <div aria-hidden="true" className={cn(redirectGrid, "hidden border-b border-hairline bg-surface-subtle/45 py-1.5 text-xs text-muted @min-[38rem]/redirects:grid")}>
              {(["enabled", "rule", "answer", "scope", "actions"] as const).map((key) => (
                <span key={key} className={cn(key === "actions" && "text-right")}>{t(`networkDns.columns.${key}`)}</span>
              ))}
            </div>
            <ul className="divide-y divide-hairline">
              {staticRedirects.map((item) => {
                const isProbed = probedRedirectId === item.id;
                const busy = busyRedirectIds.has(item.id);
                return (
                  <li key={item.id} data-slot="dns-redirect-row" data-redirect-id={item.id}
                    data-verdict={item.verdict} data-probed={isProbed ? "true" : undefined}
                    className={cn(redirectGrid, "min-h-14 gap-y-1 py-1.5 text-xs", isProbed ? "bg-accent-soft/55" : "hover:bg-surface-subtle/45")}>
                    <Switch size="sm" data-action="toggle-redirect-enable" checked={item.config.enable} disabled={busy}
                      aria-label={`${t(item.config.enable ? "networkDns.redirects.toggleDisable" : "networkDns.redirects.toggleEnable")} · ${item.displayName}`}
                      onCheckedChange={() => onToggleRedirect(item)} />
                    <div className="col-span-2 min-w-0 leading-tight @min-[38rem]/redirects:col-span-1">
                      <Tooltip content={item.displayName}>
                        <span className={cn("block truncate text-[13px] font-semibold", !item.config.enable && "text-muted")}>{item.displayName}</span>
                      </Tooltip>
                      <DnsSourcesCell sources={item.config.match_rules} empty={t("networkDns.sourceBuilder.emptyRedirectHint")} />
                    </div>
                    <div className="col-start-2 row-start-2 min-w-0 leading-tight @min-[38rem]/redirects:col-start-3 @min-[38rem]/redirects:row-start-1">
                      <RedirectVerdictBlock verdict={item.verdict} ips={item.config.result_info} />
                    </div>
                    <div className="col-span-2 col-start-3 row-start-2 min-w-0 leading-tight @min-[38rem]/redirects:col-span-1 @min-[38rem]/redirects:col-start-4 @min-[38rem]/redirects:row-start-1">
                      <CellTextList values={item.applyFlows.map((id) => t("networkDns.redirects.scopeFlow", { id }))}
                        limit={2} lines={1} empty={t("networkDns.redirects.scopeGlobal")} />
                      <Tooltip content={t(item.blockMetadata ? "networkDns.redirects.metaInterceptTip" : "networkDns.redirects.metaPassthroughTip")}>
                        <span data-slot="dns-meta-indicator" className={cn("block truncate", item.blockMetadata ? "text-muted" : "text-warn")}>
                          {t(item.blockMetadata ? "networkDns.redirects.metaIntercept" : "networkDns.redirects.metaPassthrough")}
                        </span>
                      </Tooltip>
                    </div>
                    <div className="col-start-4 row-start-1 flex justify-end @min-[38rem]/redirects:col-start-5">
                      <Tooltip content={t("networkDns.redirects.editRedirect")}>
                        <Button type="button" size="icon-sm" variant="ghost" data-action="edit-dns-redirect"
                          aria-label={`${t("networkDns.redirects.editRedirect")} · ${item.displayName}`}
                          disabled={busy} onClick={() => onEditRedirect(item)}>
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </Button>
                      </Tooltip>
                      <RowActionMenu label={`${t("networkDns.columns.actions")} · ${item.displayName}`} disabled={busy}
                        items={[{ id: "delete", icon: Trash2, tone: "danger", label: t("networkDns.redirects.deleteRedirect"), onSelect: () => setDeleteTarget(item) }]} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
      <ConfirmDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={t("networkDns.redirects.deleteConfirmTitle")}
        description={t("networkDns.redirects.deleteConfirmDesc", { name: deleteTarget?.displayName ?? "" })}
        confirmLabel={t("networkDns.redirects.deleteConfirmAction")}
        onConfirm={() => { if (deleteTarget) onDeleteRedirect(deleteTarget); }} />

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

                  <div className="divide-y divide-hairline">
                    {batch.records.map((entry, idx) => (
                      <div
                        key={idx}
                        className="grid min-w-0 grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-2 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="text-muted">
                            {t(entry.record.match_rule.t === "full" ? "networkDns.redirects.dynamicMatchFull" : "networkDns.redirects.dynamicMatchDomain")}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <RedirectVerdictBlock verdict={entry.verdict} ips={entry.record.result_info} />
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
