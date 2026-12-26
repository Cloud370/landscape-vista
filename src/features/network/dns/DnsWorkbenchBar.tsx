import { useState, type RefObject } from "react";
import { Database, Play, Plus, Radar, Search, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Input } from "@/components/ui/input";
import { RefreshButton } from "@/components/ui/refresh-button";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { ScopePicker } from "@/components/ui/scope-picker";
import { StatusDot } from "@/components/ui/status-dot";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import type { DnsFlowLane, DnsWorkbenchSummary } from "./dns-workbench-model";

export type DnsView = "pipeline" | "redirects" | "upstreams";

export function DnsWorkbenchBar({
  summary, view, lanes, scope, search, searchRef, fetching, serviceBusy, probeOpen,
  onView, onScope, onSearch, onProbe, onStart, onStop, onCache, onRefresh, onCreate,
}: {
  summary: DnsWorkbenchSummary;
  view: DnsView;
  lanes: readonly DnsFlowLane[];
  scope: string;
  search: string;
  searchRef: RefObject<HTMLInputElement | null>;
  fetching: boolean;
  serviceBusy: boolean;
  probeOpen: boolean;
  onView: (view: DnsView) => void;
  onScope: (scope: string) => void;
  onSearch: (search: string) => void;
  onProbe: () => void;
  onStart: () => void;
  onStop: () => void;
  onCache: () => void;
  onRefresh: () => Promise<unknown>;
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  const narrowPhone = useMediaQuery("(max-width: 374px)");
  const desktopBar = useMediaQuery("(min-width: 768px)");
  const [confirmStop, setConfirmStop] = useState(false);
  const { service } = summary;
  const status = t(`networkDns.service.${service.state}`);
  const ratio = `${summary.activeRules}/${summary.totalRules}`;
  const counts = { pipeline: summary.totalRules, redirects: summary.totalRedirects, upstreams: summary.upstreamsCount };
  const views = ["pipeline", "redirects", "upstreams"] as const;
  const activeLane = lanes.find((lane) => String(lane.flowId) === scope);
  const createLabel = t(`networkDns.workbench.create.${view}`);

  const flowPicker = (
    <div className="flex min-w-0 items-center gap-1.5">
      {activeLane && <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: activeLane.color }} />}
      <ScopePicker label={t("networkDns.flows.switcherLabel")} value={scope} onChange={onScope}
        all={{ value: "all", label: t("networkDns.workbench.allFlows"), count: ratio }}
        options={lanes.map((lane) => ({
          value: String(lane.flowId),
          code: `#${lane.flowId}`,
          label: lane.isDefault ? t("networkDns.workbench.defaultFlow") : (lane.flowName || t("networkDns.workbench.unnamedFlow")),
          count: `${lane.enabledCount}/${lane.totalCount}`,
          statusTone: lane.status?.phase === "failed" ? "offline"
            : lane.shadowedCount > 0 ? "degraded" : lane.status?.phase === "running" ? "healthy" : undefined,
          badge: lane.status?.last_error || lane.status?.tcp_error || lane.status?.doh_error || undefined,
        }))} />
    </div>
  );
  const ruleSearch = (
    <Input size="sm" ref={searchRef} type="search" aria-label={t("networkDns.pipeline.search")}
      placeholder={t("networkDns.pipeline.search")} value={search} onChange={(event) => onSearch(event.target.value)}
      leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />} />
  );

  return (
    <>
      <WorkbenchBar
        views={<WorkbenchViewTabs label={t("networkDns.tabs.ariaLabel")} value={view} onChange={onView}
          items={views.map((value) => ({
            value,
            label: desktopBar
              ? `${t(`networkDns.tabs.${value}`)} (${counts[value]})`
              : t(`networkDns.tabs.${value}`),
          }))} />}
        heading={<h1 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <GuideHoverCard
            topic="dnsRouting"
            facts={[
              { label: t("networkDns.kpi.activeRules"), value: ratio },
              { label: t("networkDns.kpi.upstreams"), value: summary.upstreamsCount },
              { label: t("networkDns.kpi.staticRedirects"), value: summary.totalRedirects },
            ]}
          >{t("networkDns.title")}</GuideHoverCard>
          <GuideHoverCard topic="dnsRecordCache" facts={[]} />
        </h1>}
        headingMeta={<div data-slot="dns-service-status" data-service-state={service.state} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <StatusDot size="sm" tone={service.tone} hollow={service.state === "unknown" || service.state === "idle"} />
            {t("networkDns.workbench.serviceStatus", { status })}
          </span>
          <span>{t("networkDns.kpi.activeRules")} {ratio}</span>
          <span>{t("networkDns.kpi.upstreams")} {summary.upstreamsCount}</span>
        </div>}
        scope={view === "pipeline" ? flowPicker : undefined}
        search={view === "pipeline" ? ruleSearch : undefined}
        tools={<>
          <Button type="button" variant={probeOpen ? "subtle" : "secondary"} size="sm" aria-expanded={probeOpen} onClick={onProbe}>
            <Radar className="size-3.5" aria-hidden="true" />{t("networkDns.probe.label")}
          </Button>
          {!narrowPhone && <Button type="button" variant="secondary" size="sm" data-action="open-dns-cache" onClick={onCache}>
            <Database className="size-3.5" aria-hidden="true" />{t("networkDns.cache.title")}
          </Button>}
        </>}
        actions={<>
          <RefreshButton label={t("networkDns.refresh")} disabled={fetching} onRefresh={onRefresh} />
          <Button type="button" variant="primary" size="sm" onClick={onCreate}>
            <Plus className="size-3.5" aria-hidden="true" />{createLabel}
          </Button>
          <RowActionMenu toolbar label={t("networkDns.workbench.more")} items={[
            ...(narrowPhone ? [{ id: "cache", icon: Database, label: t("networkDns.cache.title"), onSelect: onCache }] : []),
            { id: "start", icon: Play, label: t("networkDns.service.start"), disabled: serviceBusy || !service.canStart, onSelect: onStart },
            { id: "stop", icon: Square, label: t("networkDns.service.stop"), disabled: serviceBusy || !service.canStop,
              onSelect: () => setConfirmStop(true) },
          ]} />
        </>}
      />
      <ConfirmDialog open={confirmStop} onOpenChange={setConfirmStop}
        title={t("networkDns.service.stopConfirmTitle")} description={t("networkDns.service.stopConfirmDesc")}
        confirmLabel={t("networkDns.service.stopConfirmAction")} onConfirm={onStop} />
    </>
  );
}
