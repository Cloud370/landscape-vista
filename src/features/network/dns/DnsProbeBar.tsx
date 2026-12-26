import { useId, useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, ChevronDown, Eye, Radar, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type {
  DnsFlowLane,
  DnsProbeMatch,
  DnsTraceOutcome,
} from "./dns-workbench-model";

export interface DnsProbeState {
  domain: string;
  flowId: number;
  checkedAt?: number;
  status: "idle" | "loading" | "invalid" | "error" | "done";
  trace: DnsTraceOutcome | null;
  match: DnsProbeMatch | null;
}

interface DnsProbeBarProps {
  inputDomain: string;
  probeFlowId: number;
  flowLanes: readonly DnsFlowLane[];
  sampleDomains: readonly string[];
  probe: DnsProbeState;
  onChangeDomain: (value: string) => void;
  onChangeFlowId: (flowId: number) => void;
  onSubmitProbe: (domain?: string, flowId?: number) => void;
  onClearProbe: () => void;
}

export function DnsProbeBar({
  inputDomain,
  probeFlowId,
  flowLanes,
  sampleDomains,
  probe,
  onChangeDomain,
  onChangeFlowId,
  onSubmitProbe,
  onClearProbe,
}: DnsProbeBarProps) {
  const { t, i18n } = useTranslation();
  const contentId = useId();
  const [expanded, setExpanded] = useState(false);

  const flowOptions = useMemo(
    () =>
      flowLanes.map((lane) => ({
        value: String(lane.flowId),
        label: lane.isDefault
          ? t("networkDns.flows.defaultName")
          : lane.flowName
            ? t("networkDns.flows.customNamed", { id: lane.flowId, name: lane.flowName })
            : t("networkDns.flows.customName", { id: lane.flowId }),
        icon: (
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: lane.color }}
          />
        ),
        meta: t("networkDns.flows.ruleCount", {
          enabled: lane.enabledCount,
          total: lane.totalCount,
        }),
      })),
    [flowLanes, t],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmitProbe(inputDomain, probeFlowId);
  };

  const policy = probe.trace?.policy ?? null;
  const hasResultStrip = probe.status !== "idle";

  return (
    <div
      data-slot="dns-probe-bar"
      className="border-b border-hairline bg-surface-subtle/35 px-3 py-1 sm:px-5"
    >
      <button type="button" aria-expanded={expanded} aria-controls={contentId}
        onClick={() => setExpanded(!expanded)}
        className="flex min-h-7 cursor-pointer items-center gap-1.5 rounded-sm text-xs font-medium text-ink outline-accent hover:text-accent focus-visible:outline-2">
        <Radar className="size-3.5 text-accent" aria-hidden="true" />
        {t("networkDns.probe.label")}
        <ChevronDown className={cn("size-3.5 text-muted transition-transform", expanded && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={contentId} hidden={!expanded} className="pb-1">
        <form
          onSubmit={handleSubmit}
          className="flex flex-wrap items-center gap-2"
        >
          {/* Compact inline domain input */}
          <div className="relative min-w-0 flex-1 basis-full sm:max-w-[21rem] sm:basis-40">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-hint"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <input
              id="dns-probe-domain-input"
              aria-label={t("networkDns.probe.label")}
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={inputDomain}
              onChange={(event) => onChangeDomain(event.target.value)}
              placeholder={t("networkDns.probe.placeholder")}
              className="h-8 w-full min-w-0 rounded-control border border-hairline bg-surface pr-3 pl-8 font-mono text-base text-ink shadow-card outline-none transition-colors placeholder:font-sans placeholder:text-xs placeholder:text-hint hover:border-muted/40 focus:border-accent focus:ring-2 focus:ring-accent/15 md:text-xs"
            />
          </div>

          {/* Optional Flow Selector + Submit kept paired on mobile */}
          <div className="flex items-center gap-2">
            <SelectMenu
              label={t("networkDns.probe.flowLabel")}
              value={String(probeFlowId)}
              options={flowOptions}
              onChange={(next) => onChangeFlowId(Number(next))}
            />

            <Button
              type="submit"
              variant="primary"
              size="xs"
              data-action="run-dns-probe"
              disabled={probe.status === "loading"}
            >
              <span>
                {t(probe.status === "loading" ? "networkDns.probe.running" : "networkDns.probe.run")}
              </span>
            </Button>
          </div>

          <Tooltip content={t("networkDns.probe.readOnlyTip")}>
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Eye className="size-3 shrink-0" aria-hidden="true" />
              {t("networkDns.probe.readOnly")}
            </span>
          </Tooltip>

          {/* Probe examples */}
          {sampleDomains.length > 0 ? (
            <div className="hidden min-w-0 flex-wrap items-center gap-1 lg:ml-auto xl:flex">
              <span className="text-[0.6875rem] text-hint">{t("networkDns.probe.samples")}</span>
              {sampleDomains.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    onChangeDomain(sample);
                    onSubmitProbe(sample, probeFlowId);
                  }}
                  className="cursor-pointer rounded-badge border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted transition-colors hover:border-accent/40 hover:bg-accent-soft/50 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {sample}
                </button>
              ))}
            </div>
          ) : null}
        </form>

        {/* Resolved Verdict Strip */}
        {hasResultStrip ? (
          <div
            data-slot="dns-probe-verdict"
            aria-live="polite"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-control border border-hairline bg-surface px-3 py-2 text-xs tabular-nums"
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">
              {probe.status === "loading" ? (
                <span className="text-muted">{t("networkDns.probe.running")}</span>
              ) : probe.status === "invalid" ? (
                <span className="text-warn">{t("networkDns.probe.invalidDomain")}</span>
              ) : probe.status === "error" ? (
                <span className="text-danger">{t("networkDns.probe.failed")}</span>
              ) : !policy ? (
                <span className="text-muted">{t("networkDns.probe.noMatch")}</span>
              ) : (
                <>
                  <CheckCircle2
                    className="size-3.5 shrink-0 text-accent"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <strong className="font-mono font-semibold text-ink">{probe.domain}</strong>

                  {policy.redirect ? (
                    <Badge variant="accent" size="sm">
                      {t("networkDns.probe.redirectHit")}
                    </Badge>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-badge border border-accent/25 bg-accent-soft px-2 py-0.5 text-[0.6875rem] font-medium text-accent">
                      {probe.match?.matchedRuleIndex !== null && probe.match?.matchedRuleIndex !== undefined
                        ? t("networkDns.probe.ruleHit", { index: probe.match.matchedRuleIndex })
                        : t("networkDns.probe.matchedBadge")}
                      {policy.rule ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{policy.rule}</span>
                        </>
                      ) : (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{t("networkDns.probe.ruleLabelFallback")}</span>
                        </>
                      )}
                    </span>
                  )}

                  {policy.upstream ? (
                    <>
                          <span className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface-subtle px-2 py-0.5 font-mono text-[0.6875rem] text-ink">
                        {policy.upstream}
                      </span>
                    </>
                  ) : null}

                  {policy.queryFiltered ? (
                    <Badge variant="warn" size="sm">
                      {t("networkDns.probe.filteredFlag")}
                    </Badge>
                  ) : null}

                  <span className="inline-flex items-center gap-1 text-[0.6875rem] text-muted">
                    <StatusDot tone={policy.cacheHit ? "healthy" : "hint"} size="sm" />
                    <span>
                      {t(policy.cacheHit ? "networkDns.probe.cacheHit" : "networkDns.probe.cacheMiss")}
                    </span>
                  </span>

                  <span className="font-mono text-[0.6875rem] text-muted [overflow-wrap:anywhere]">
                    {policy.records.length > 0
                      ? policy.records
                          .slice(0, 3)
                          .map((rec) =>
                            t("networkDns.probe.recordItem", {
                              type: rec.rr_type,
                              data: rec.data,
                              ttl: rec.ttl,
                            }),
                          )
                          .join(" · ")
                      : t("networkDns.probe.noRecords")}
                  </span>

                  {policy.action && policy.action !== "keep_going" ? (
                    <span
                      className={cn(
                        "inline-flex items-center rounded-badge border px-1.5 py-0.5 text-[0.6875rem] font-medium",
                        policy.blocked
                          ? "border-dns-block/25 bg-dns-block/10 text-dns-block"
                          : "border-hairline bg-surface-subtle text-muted",
                      )}
                    >
                      {policy.flowId !== undefined
                        ? t("networkDns.probe.markRedirect", { id: policy.flowId })
                        : policy.action === "direct"
                          ? t("networkDns.probe.markDirect")
                          : t("networkDns.probe.markDrop")}
                    </span>
                  ) : null}
                </>
              )}
            </div>

            {probe.checkedAt !== undefined ? (
              <time dateTime={new Date(probe.checkedAt).toISOString()} className="font-mono text-xs text-muted">
                {t("networkDns.probe.checkedScope", {
                  id: probe.flowId,
                  time: new Date(probe.checkedAt).toLocaleTimeString(i18n.language),
                })}
              </time>
            ) : null}

            <button
              type="button"
              data-action="clear-dns-probe"
              aria-label={t("networkDns.probe.clear")}
              onClick={onClearProbe}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
