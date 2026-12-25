import { useMemo, useState, type FormEvent } from "react";
import { Activity, ArrowDown, ArrowUp, ChevronRight, Compass, ScrollText } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Button } from "@/components/ui/button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { DomainInput, TraceResult } from "@/features/diagnostics/DomainTraceDrawer";
import { isIssueEvent, type OverviewSnapshot, type TopDeviceSummary } from "@/lib/domain/overview";
import { useDomainTrace } from "@/features/diagnostics/useDomainTrace";
import { cn, formatBitRateInline } from "@/lib/utils";
import { TrafficShareBar } from "./TrafficSummary";

type EventFilterKey = "all" | "issues";
const INLINE_TRACE_SAMPLES = ["netflix.com", "github.com", "bilibili.com"] as const;

export function LiveDockPanel({ data, onSelectDevice, onTrace }: {
  data: OverviewSnapshot;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onTrace: (domain: string) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { capture } = data;
  const [eventFilter, setEventFilter] = useState<EventFilterKey>("all");
  const [quickTraceInput, setQuickTraceInput] = useState(__VISTA_MOCK__ ? "netflix.com" : "");
  const trace = useDomainTrace(data, __VISTA_MOCK__ ? "netflix.com" : "");
  const eventFilterOptions: readonly SegmentedOption<EventFilterKey>[] = useMemo(
    () => [
      { value: "all", label: t("overview.eventsFilter.all") },
      { value: "issues", label: t("overview.eventsFilter.issues") },
    ],
    [t],
  );
  const events = data.events ?? [];
  const visibleEvents = !capture && eventFilter === "issues" ? events.filter(isIssueEvent) : events;

  function handleQuickTraceSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = quickTraceInput.trim();
    if (!cleaned) return;
    trace.run(cleaned);
  }

  return (
    <aside className="flex min-w-0 shrink-0 flex-col divide-y divide-hairline border-t border-hairline bg-surface lg:max-xl:grid lg:max-xl:grid-cols-2 lg:max-xl:divide-y-0 xl:sticky xl:top-(--workspace-top) xl:h-(--workspace-height) xl:w-[clamp(22rem,26.4vw,26.25rem)] xl:overflow-y-auto xl:border-t-0 xl:border-l">
      <div className="divide-y divide-hairline lg:max-xl:contents lg:max-xl:divide-y-0 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        {/* Active devices */}
        <section className="lg:max-xl:border-r lg:max-xl:border-hairline">
          <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-2.5 xl:short:py-1.5 2xl:px-5">
            <h2 className="text-sm font-semibold text-ink">{t("overview.topDevices")}</h2>
            <Button variant="ghost" size="xs" onClick={() => navigate("/devices")}>
              {t("overview.viewAllDevices")}
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          {data.topDevices.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">{t(data.kpis.tcpConnections === null ? "overview.noMetrics" : "overview.emptyDevices")}</p>
          ) : (
            <div className="divide-y divide-hairline">
              {data.topDevices.slice(0, 5).map((device) => (
                <button
                  key={device.entryId}
                  type="button"
                  onClick={() => onSelectDevice(device)}
                  className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-subtle/60 xl:py-1.5 xl:short:gap-2 2xl:px-5 2xl:tall:py-3"
                >
                  <DeviceArtwork kind={device.kind} className="size-[18px] shrink-0" />
                  <div className="min-w-0 flex-1 xl:short:grid xl:short:grid-cols-[minmax(0,1fr)_auto_auto] xl:short:items-center xl:short:gap-2">
                    <div className="flex items-center justify-between gap-2 xl:short:contents">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="min-w-0 text-[0.8125rem] font-medium text-ink max-[360px]:[overflow-wrap:anywhere] min-[361px]:truncate">
                          {device.name}
                        </span>
                        <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] text-muted xl:short:hidden">
                          {device.routeLabel}
                        </span>
                      </div>
                      <span className="flex shrink-0 items-center gap-1 font-mono text-xs text-ink tabular-nums">
                        <ArrowDown className="size-3 text-download" aria-label={t("overview.download")} />
                        {formatBitRateInline(device.downloadBps)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 xl:short:contents">
                      <span className="min-w-[13ch] shrink-0 font-mono text-xs text-muted tabular-nums xl:short:hidden">
                        {device.ip ?? device.ifaceName}
                      </span>
                      <div className="flex-1 xl:short:hidden">
                        <TrafficShareBar share={device} />
                      </div>
                      <span className="flex min-w-[12ch] shrink-0 items-center justify-end gap-1 font-mono text-xs text-muted tabular-nums xl:short:min-w-[11ch]">
                        <ArrowUp className="size-3 text-upload" aria-label={t("overview.upload")} />
                        {formatBitRateInline(device.uploadBps)}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Recent events */}
        <section>
          <div className="flex items-center justify-between gap-2 bg-surface px-4 py-2.5 xl:sticky xl:top-0 xl:z-10 xl:short:py-1.5 2xl:px-5">
            <h2 className="text-sm font-semibold text-ink">{t(capture ? "overview.capture.summary" : "overview.recentEvents")}</h2>
            {capture ? (
              <span className="text-xs text-muted tabular-nums">
                {t("overview.capture.origin", { version: capture.version, date: new Date(data.updatedAtIso).toLocaleDateString() })}
              </span>
            ) : <SegmentedControl
              options={eventFilterOptions}
              value={eventFilter}
              onChange={setEventFilter}
              ariaLabel={t("overview.eventsFilter.label")}
            />}
          </div>

          {visibleEvents.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">
              {t(!data.events ? "overview.noEventData" : eventFilter === "issues" ? "overview.emptyIssues" : "overview.emptyEvents")}
            </p>
          ) : (
            <ol className="px-4 pb-2 2xl:px-5">
              {visibleEvents.slice(0, 4).map((ev) => (
                <li
                  key={ev.id}
                  className="relative flex items-start gap-3 py-2 before:absolute before:top-4 before:-bottom-4 before:left-[3px] before:w-px before:bg-hairline last:before:hidden xl:py-1.5 2xl:tall:py-3"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative mt-1.5 size-[7px] shrink-0 rounded-full ring-[3px] ring-surface",
                      ev.level === "healthy" && "bg-healthy",
                      ev.level === "warn" && "bg-warn",
                      ev.level === "danger" && "bg-danger",
                      ev.level === "info" && "bg-accent",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[0.8125rem] font-medium text-ink">
                        {t(ev.titleKey, ev.params)}
                      </p>
                      <span className="shrink-0 font-mono text-xs text-hint tabular-nums">
                        {ev.timeLabel}
                      </span>
                    </div>
                    {ev.detailKey ? (
                      <p className="mt-0.5 text-xs text-muted">
                        {t(ev.detailKey, ev.params)}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {/* Quick trace stays accessible while the list scrolls. */}
      <section className="mt-auto min-w-0 shrink-0 xl:max-h-[65dvh] xl:overflow-y-auto space-y-2 bg-canvas p-4 lg:max-xl:col-span-full lg:max-xl:grid lg:max-xl:grid-cols-2 lg:max-xl:gap-x-8 lg:max-xl:border-t lg:max-xl:border-hairline xl:short:py-3 2xl:px-5 2xl:tall:space-y-3 2xl:tall:py-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Compass className="h-4 w-4 text-accent" strokeWidth={1.6} />
            <h2 className="text-sm font-semibold text-ink">{t(capture ? "overview.capture.trace" : "overview.quickTrace.title")}</h2>
          </div>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onTrace(trace.domain)}
          >
            {t("overview.quickTrace.expand")}
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        <form onSubmit={handleQuickTraceSubmit} className="flex items-center gap-2">
          <DomainInput compact value={quickTraceInput} onChange={setQuickTraceInput} />
          <Button type="submit" variant="primary" size="sm">
            {t("trace.run")}
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          {INLINE_TRACE_SAMPLES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setQuickTraceInput(sample);
                trace.run(sample);
              }}
              className={cn(
                "cursor-pointer rounded-[var(--radius-badge)] border px-2 py-0.5 font-mono text-xs transition-colors",
                trace.domain === sample
                  ? "border-accent/40 bg-accent-soft text-accent"
                  : "border-hairline bg-surface text-muted hover:text-ink",
              )}
            >
              {sample}
            </button>
          ))}
        </div>

        <div aria-live="polite" className="min-w-0 lg:max-xl:col-start-2 lg:max-xl:row-span-3 lg:max-xl:row-start-1 lg:max-xl:self-center">
          <TraceResult trace={trace} compact />
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-2.5 md:hidden">
          <Button variant="secondary" size="xs" onClick={() => navigate("/insights/connections")}>
            <Activity className="size-3.5 text-muted" strokeWidth={1.6} />
            {t("nav.sub.insightsConnections")}
          </Button>
          <Button variant="secondary" size="xs" onClick={() => navigate("/insights/dns")}>
            <ScrollText className="size-3.5 text-muted" strokeWidth={1.6} />
            {t("nav.sub.insightsDns")}
          </Button>
        </div>
      </section>
    </aside>
  );
}
