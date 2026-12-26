import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Compass, Globe, Search } from "lucide-react";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { normalizeDomainInput, type OverviewSnapshot, type TopDeviceSummary } from "@/lib/domain/overview";
import type { LoggedDnsQuery } from "@/lib/domain/trace";
import { useDomainTrace } from "./useDomainTrace";
import { cn } from "@/lib/utils";

function DomainInput({ value, onChange, compact = false }: {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <textarea
      rows={1}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="go"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }
      }}
      aria-label={t(compact ? "overview.quickTrace.title" : "trace.title")}
      placeholder={t(compact ? "overview.quickTrace.placeholder" : "trace.placeholder")}
      className={cn(
        "block min-w-0 resize-none rounded-control border border-hairline bg-surface text-[0.8125rem] leading-5 text-ink [field-sizing:content] [overflow-wrap:anywhere] placeholder:font-sans placeholder:text-muted focus:border-accent focus:outline-none",
        compact ? "min-h-8 flex-1 px-2.5 py-[5px] font-mono" : "min-h-9 w-full py-[7px] pr-3 pl-8",
      )}
    />
  );
}

export function TraceResult({ trace, compact = false }: {
  trace: ReturnType<typeof useDomainTrace>;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const { domain, result } = trace;
  if (!domain) return null;
  if (trace.loading) return <p className="text-xs text-muted">{t("common.loading")}</p>;
  if (trace.failed) return <p className="text-xs text-muted">{t("trace.failed")}</p>;
  if (!trace.valid) return <p className="text-xs text-muted">{t("trace.invalid")}</p>;
  if (!result?.policy) return <p className="text-xs text-muted">{t("trace.unavailable")}</p>;

  const { policy, exits } = result;
  const rule = policy.rule ?? t(policy.action ? "trace.defaultRule" : "trace.noRule");
  const filter = policy.filter ? t(`trace.filters.${policy.filter}`) : t("status.unknownService");
  const upstream = policy.upstream ?? t("status.unknownService");
  const mark = policy.flowId !== undefined
    ? t("trace.redirect", { id: policy.flowId })
    : policy.action ? t(`trace.actions.${policy.action}`) : t("status.unknownService");
  const target = policy.blocked ? t("trace.blocked") : exits.map(({ kind, label }) =>
    t(kind === "netns" ? "trace.container" : "trace.interface", { name: label }),
  ).join(" · ") || t("trace.unknownExit");
  const records = (items: typeof policy.records) => items.map(({ name, rr_type, data, ttl }, index) => (
    <span className="block font-mono" key={index}>
      {name && normalizeDomainInput(name) !== domain ? `${name} · ` : ""}
      {t("trace.record", { type: rr_type, data, ttl })}
    </span>
  ));

  return (
    <div className={cn(
      "min-w-0 rounded-card border border-hairline bg-surface/75 text-xs leading-relaxed text-ink tabular-nums [overflow-wrap:anywhere]",
      compact ? "space-y-1 px-3 py-2" : "divide-y divide-hairline",
    )}>
      <div className={cn("flex items-start justify-between gap-3", !compact && "px-3.5 py-3")}>
        <strong className="min-w-0 font-mono font-semibold">{domain}</strong>
        <span className="flex shrink-0 items-center gap-1.5 text-muted">
          <span className={cn("size-1.5 rounded-full", policy.cacheHit ? "bg-cache" : "bg-muted/60")} />
          {t(policy.cacheHit ? "trace.cacheHit" : "trace.cacheMiss")}
        </span>
      </div>
      <div className={cn(!compact && "space-y-3 p-3.5")}>
        {!compact ? (
          <h3 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
            <Globe className="size-4 text-download" />
            <GuideHoverCard topic="rule" facts={[
              { label: t("trace.rule"), value: rule },
              { label: t("trace.filter"), value: filter },
              { label: t("trace.upstream"), value: upstream },
            ]}>{t("trace.stepDns")}</GuideHoverCard>
          </h3>
        ) : null}
        <dl className={compact ? "space-y-0.5" : "space-y-2.5"}>
          <KeyValueRow variant="compact" label={t("trace.rule")}>
            <span className="font-mono">{rule}{compact ? ` · ${filter}` : ""}</span>
          </KeyValueRow>
          {compact ? null : <KeyValueRow variant="compact" label={t("trace.filter")}><span className="font-mono">{filter}</span></KeyValueRow>}
          {policy.queryFiltered ? <KeyValueRow variant="compact" label={t("trace.query")}>{t("trace.filtered")}</KeyValueRow> : null}
          {policy.redirect ? <KeyValueRow variant="compact" label={t("trace.rewrite")}>{policy.redirect}</KeyValueRow> : null}
          <KeyValueRow variant="compact" label={t("trace.upstream")}><span className="font-mono">{upstream}</span></KeyValueRow>
          <KeyValueRow variant="compact" label={t("trace.resolvedIp")}>{policy.records.length ? records(policy.records) : t("trace.noRecord")}</KeyValueRow>
          {policy.cached.length && !compact ? (
            <KeyValueRow variant="compact" label={t("trace.cachedRecords")}>{records(policy.cached)}</KeyValueRow>
          ) : null}
        </dl>
      </div>
      <div className={cn(!compact && "space-y-3 p-3.5")}>
        {!compact ? (
          <h3 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
            <Compass className="size-4 text-memory" />
            <GuideHoverCard topic="mark" facts={[
              { label: t("trace.policy"), value: mark },
              { label: t("trace.stepExit"), kind: "path", chips: [
                { text: policy.flowName ?? t("trace.unknownExit") },
                { text: target, tone: policy.blocked ? "warn" : "accent" },
              ] },
            ]}>{t("trace.stepFlow")}</GuideHoverCard>
          </h3>
        ) : null}
        <dl className={compact ? "space-y-0.5" : "space-y-2.5"}>
          <KeyValueRow variant="compact" label={t("trace.policy")}>
            <span className="font-mono">{mark}</span>
            {compact && policy.flowName ? ` · ${policy.flowName}` : null}
          </KeyValueRow>
          {!compact && policy.flowName ? <KeyValueRow variant="compact" label={t("trace.route")}>{policy.flowName}</KeyValueRow> : null}
          <KeyValueRow variant="compact" label={t("trace.stepExit")}>
            <span className={policy.blocked ? "text-warn" : "text-accent"}>{target}</span>
          </KeyValueRow>
        </dl>
      </div>
    </div>
  );
}

interface DomainTraceDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot?: OverviewSnapshot;
  initialDomain?: string;
  deviceContext?: TopDeviceSummary | null;
  flowId?: number;
  logged?: LoggedDnsQuery;
  onManageNetwork: () => void;
}

function TraceForm({ snapshot, initialDomain, deviceContext, flowId, logged }: Pick<
  DomainTraceDrawerProps, "snapshot" | "initialDomain" | "deviceContext" | "flowId" | "logged"
>) {
  const { t } = useTranslation();
  const samples = snapshot?.tracePolicies.flatMap(({ domains }) => domains.slice(0, 1)) ?? [];
  const seed = initialDomain || samples[0] || (__VISTA_MOCK__ ? "example.com" : "");
  const [input, setInput] = useState(seed);
  const trace = useDomainTrace(snapshot, seed, deviceContext, flowId, logged);
  const match = trace.deviceMatch;
  if (logged) {
    return (
      <div className="min-w-0 space-y-4">
        <section data-slot="trace-logged-query" className="space-y-1.5">
          <h3 className="text-sm font-semibold">{t("trace.loggedQuery")}</h3>
          <dl>
            <KeyValueRow label={t("dnsLogs.detail.domain")} mono>{logged.domain}</KeyValueRow>
            <KeyValueRow label={t("trace.query")} mono>{logged.recordType}</KeyValueRow>
            <KeyValueRow label={t("dnsLogs.detail.flow")} mono>{`#${logged.flowId}`}</KeyValueRow>
            <KeyValueRow label={t("dnsLogs.detail.client")} mono>{logged.client}</KeyValueRow>
          </dl>
        </section>
        <section data-slot="trace-live-check" className="space-y-2 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {t(__VISTA_MOCK__ ? "trace.previewCheck" : "trace.liveCheck")}
            </h3>
            {trace.recordType && (
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-muted">{`${trace.recordType} · #${trace.flowId}`}</span>
                <Button type="button" size="xs" variant="secondary" onClick={() => trace.run(logged.domain)}>
                  {t("trace.run")}
                </Button>
              </div>
            )}
          </div>
          <div aria-live="polite">
            {trace.recordType
              ? <TraceResult trace={trace} />
              : <p className="text-xs text-muted">{t("trace.unsupportedType", { type: logged.recordType })}</p>}
          </div>
        </section>
        {deviceContext && (
          <section data-slot="trace-device-match" className="space-y-1.5 border-t border-hairline pt-3">
            <h3 className="text-sm font-semibold">{t("trace.deviceMatch", { device: deviceContext.name })}</h3>
            {match ? (
              <dl>
                <KeyValueRow label={t("trace.ipv4Flow")} mono>{`#${match.effective_flow_id_v4}`}</KeyValueRow>
                <KeyValueRow label={t("trace.ipv6Flow")} mono>{`#${match.effective_flow_id_v6}`}</KeyValueRow>
              </dl>
            ) : (
              <p className="text-xs text-muted">{t(trace.deviceMatchLoading ? "common.loading" : "trace.deviceMatchUnavailable")}</p>
            )}
          </section>
        )}
      </div>
    );
  }
  return (
    <div className="min-w-0 space-y-3.5">
      <form onSubmit={(e) => { e.preventDefault(); trace.run(input); }} className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
          <DomainInput value={input} onChange={setInput} />
        </div>
        <Button type="submit" variant="primary" size="md">{t("trace.run")}</Button>
      </form>
      {samples.length ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs text-muted">{t("trace.samplesLabel")}</span>
          {samples.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => { setInput(sample); trace.run(sample); }}
              className="min-w-0 cursor-pointer rounded-control px-1 py-0.5 font-mono text-xs text-muted [overflow-wrap:anywhere] hover:bg-accent-soft hover:text-accent"
            >
              {sample}
            </button>
          ))}
        </div>
      ) : null}
      <div aria-live="polite">
        {!trace.domain ? <p className="flex gap-3 text-xs text-muted">
          <GuideHoverCard topic="rule" facts={[]}>{t("trace.stepDns")}</GuideHoverCard>
          <GuideHoverCard topic="mark" facts={[]}>{t("trace.stepFlow")}</GuideHoverCard>
        </p> : <TraceResult trace={trace} />}
      </div>
      <p className="text-xs leading-relaxed text-muted">{t(__VISTA_MOCK__ ? "trace.note" : "trace.liveNote")}</p>
    </div>
  );
}

export function DomainTraceDrawer({
  open, onOpenChange, snapshot, initialDomain, deviceContext, flowId, logged, onManageNetwork,
}: DomainTraceDrawerProps) {
  const { t } = useTranslation();
  return (
    <ResponsiveDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t("trace.title")}
      subtitle={snapshot?.capture && !logged ? t("overview.capture.exampleNote") : deviceContext ? t("trace.subtitleForDevice", { device: deviceContext.name }) : t("trace.subtitle")}
      closeLabel={t("trace.close")}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t("trace.close")}</Button>
          <Button variant="primary" size="sm" onClick={() => { onOpenChange(false); onManageNetwork(); }}>
            {t("trace.openInNetwork")}
          </Button>
        </div>
      }
    >
      <TraceForm key={initialDomain} snapshot={snapshot} initialDomain={initialDomain} deviceContext={deviceContext} flowId={flowId} logged={logged} />
    </ResponsiveDrawer>
  );
}
