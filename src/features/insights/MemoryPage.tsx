import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Layers, MemoryStick, RefreshCw } from "lucide-react";
import { SectionPage } from "@/components/layout/SectionSubNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar } from "@/components/ui/meter-bar";
import { Tooltip } from "@/components/ui/tooltip";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { createInsightsApi } from "@/lib/api/insights";
import type { memorySnapshot } from "@/lib/domain/insights";
import { queryKeys } from "@/lib/query-keys";
import type { VistaSectionMeta } from "@/router/routes";

type Snapshot = ReturnType<typeof memorySnapshot>;

function formatSize(bytes: number, locale: string) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) {
    unit++;
    bytes /= 1024;
  }
  return `${bytes.toLocaleString(locale, { maximumFractionDigits: 2 })} ${units[unit]}`;
}

function SnapshotValues({ snapshot }: { snapshot: Snapshot }) {
  const { t, i18n } = useTranslation();
  const time = new Date(snapshot.timestampMs);
  const metrics = [
    { label: "memory.rss", value: snapshot.meta.process_rss_bytes },
    { label: "memory.live", value: snapshot.meta.total_live_bytes },
  ];
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-3">
      {metrics.map(({ label, value }) => (
        <div key={label} className="min-w-0 p-4 even:border-l even:border-hairline sm:px-6 sm:py-5">
          <dt className="text-xs text-muted">{t(label)}</dt>
          <dd className="mt-1.5 font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-xl">
            {value == null ? t("about.notReported") : formatSize(value, i18n.language)}
          </dd>
          {value != null && <dd className="mt-1 text-xs text-muted tabular-nums">{t("memory.bytes", { bytes: value.toLocaleString(i18n.language) })}</dd>}
        </div>
      ))}
      <div className="col-span-2 flex items-baseline justify-between gap-2 border-t border-hairline px-4 py-3 sm:col-span-1 sm:block sm:border-t-0 sm:border-l sm:px-6 sm:py-5">
        <dt className="text-xs text-muted">{t("memory.sampled")}</dt>
        <dd className="text-[13px] tabular-nums sm:mt-1.5">
          <time dateTime={time.toISOString()} className="flex items-baseline gap-2 sm:flex-col sm:gap-1">
            <span className="font-medium sm:text-xl sm:font-semibold">{time.toLocaleTimeString(i18n.language, { hour12: false })}</span>
            <span className="text-xs text-muted">{time.toLocaleDateString(i18n.language)}</span>
          </time>
        </dd>
      </div>
    </dl>
  );
}

function Subsystems({ modules, totalLiveBytes }: { modules: Snapshot["modules"]; totalLiveBytes: number }) {
  const { t, i18n } = useTranslation();
  const percent = new Intl.NumberFormat(i18n.language, { style: "percent", maximumFractionDigits: 2 });
  return (
    <Card padding="none" data-slot="memory-modules">
      <CardHeader actions={<Badge variant="neutral">{t("memory.moduleCount", { count: modules.length })}</Badge>}>
        <CardTitle icon={Layers}>{t("memory.modulesTitle")}</CardTitle>
        <p className="mt-1 text-xs text-muted">
          {t("memory.shareDenominator", { total: formatSize(totalLiveBytes, i18n.language) })}
        </p>
      </CardHeader>
      {modules.length ? (
        <ul className="divide-y divide-hairline px-4 py-1 text-[13px] tabular-nums sm:px-6">
          {modules.map(({ subsystem, live_bytes, share }) => (
            <li key={subsystem} className="grid min-w-0 grid-cols-[1fr_4rem_6rem] items-center gap-x-3 gap-y-2 py-3 lg:grid-cols-[10rem_1fr_4.5rem_7rem] lg:gap-x-5">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {t(`memory.modules.${subsystem}`, { defaultValue: t("memory.other") })}
              </span>
              <div className="col-span-full row-start-2 min-w-0 lg:col-span-1 lg:col-start-2 lg:row-start-1">
                {share != null && <MeterBar tone="memory" percent={share * 100} />}
              </div>
              <span className="text-right text-xs text-muted">
                {share == null ? t("about.notReported") : percent.format(share)}
              </span>
              <Tooltip content={t("memory.bytes", { bytes: live_bytes.toLocaleString(i18n.language) })}>
                <span tabIndex={0} className="text-right font-medium outline-accent focus-visible:outline-2">
                  {formatSize(live_bytes, i18n.language)}
                </span>
              </Tooltip>
            </li>
          ))}
        </ul>
      ) : <p className="p-4 text-[13px] text-muted">{t("memory.empty")}</p>}
    </Card>
  );
}

export function MemoryPage({ section }: { section: VistaSectionMeta }) {
  const { t, i18n } = useTranslation();
  const system = useRouterSystem();
  const insights = createInsightsApi(system.capabilities ?? null);
  const enabled = insights.availability.memory;
  const query = useQuery({
    queryKey: queryKeys.insights.memory, enabled, retry: false, refetchOnWindowFocus: false,
    queryFn: ({ signal }) => insights.memorySnapshot(signal),
  });
  const snapshot = enabled ? query.data : null;
  const busy = enabled ? query.isFetching : system.isFetching;
  const status = system.capabilities === undefined ? "about.loading"
    : system.capabilities === null ? "memory.unknown"
    : !enabled || snapshot === null ? "memory.unavailable"
    : query.isError ? (snapshot ? "memory.stale" : "memory.failed")
    : query.isPending ? "about.loading" : null;
  const value = (bytes?: number | null) => bytes == null ? t("about.notReported") : formatSize(bytes, i18n.language);

  return (
    <SectionPage section={section}>
      <Card padding="none" data-slot="memory-snapshot" aria-busy={busy}>
        <CardHeader actions={
          <Button type="button" size="sm" disabled={busy} data-action="refresh-memory"
            onClick={() => enabled ? void query.refetch() : system.refresh()}>
            <RefreshCw className={`size-3.5 ${busy ? "motion-safe:animate-spin" : ""}`} strokeWidth={1.6} />
            {t("memory.refresh")}
          </Button>
        }>
          <CardTitle icon={MemoryStick}>
            {t("memory.title")}
            <GuideHoverCard topic="processMemory" facts={[
              { label: t("memory.rss"), value: value(snapshot?.meta.process_rss_bytes) },
              { label: t("memory.live"), value: value(snapshot?.meta.total_live_bytes) },
            ]} />
          </CardTitle>
        </CardHeader>
        {status && <p role="status" className="p-4 text-[13px] leading-5 text-muted sm:px-6">{t(status)}</p>}
        {snapshot && <SnapshotValues snapshot={snapshot} />}
      </Card>
      {snapshot && <Subsystems modules={snapshot.modules} totalLiveBytes={snapshot.meta.total_live_bytes} />}
    </SectionPage>
  );
}
