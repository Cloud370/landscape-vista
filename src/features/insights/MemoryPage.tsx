import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { ledgerText } from "@/components/ui/table";
import { LedgerFrame, ledgerGridRow } from "@/components/ui/ledger-frame";
import { MeterBar } from "@/components/ui/meter-bar";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar } from "@/components/ui/workbench-bar";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { createInsightsApi } from "@/lib/api/insights";
import type { memorySnapshot } from "@/lib/domain/insights";
import { queryKeys } from "@/lib/query-keys";

import { InsightToolbarAction } from "./InsightToolbarAction";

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
  const metrics = [
    { label: "memory.rss", value: snapshot.meta.process_rss_bytes },
    { label: "memory.live", value: snapshot.meta.total_live_bytes },
  ];
  return (
    <dl className="grid grid-cols-2 border-b border-hairline sm:max-w-xl">
      {metrics.map(({ label, value }) => (
        <div key={label} className="min-w-0 px-3 py-2.5 even:border-l even:border-hairline">
          <dt className="text-xs text-muted">{t(label)}</dt>
          <dd className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]">
            {value == null ? t("about.notReported") : formatSize(value, i18n.language)}
          </dd>
          {value != null && <dd className="mt-1 text-xs text-muted tabular-nums">{t("memory.bytes", { bytes: value.toLocaleString(i18n.language) })}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Subsystems({ modules, totalLiveBytes }: { modules: Snapshot["modules"]; totalLiveBytes: number }) {
  const { t, i18n } = useTranslation();
  const percent = new Intl.NumberFormat(i18n.language, { style: "percent", maximumFractionDigits: 2 });
  return (
    <div data-slot="memory-modules">
      <LedgerFrame label={t("memory.modulesTitle")}
        headerClassName="flex justify-between gap-2 px-3"
        header={
          <>
            <span className="truncate">
              <GuideHoverCard
                topic="processMemory"
                facts={[{ label: t("memory.live"), value: formatSize(totalLiveBytes, i18n.language) }]}
              >
                {t("memory.modulesTitle")}
              </GuideHoverCard>
            </span>
            <span className="shrink-0">{t("memory.moduleCount", { count: modules.length })}</span>
          </>
        }>
        {modules.length ? (
          <ul className="text-sm tabular-nums" aria-label={t("memory.shareDenominator", { total: formatSize(totalLiveBytes, i18n.language) })}>
            {modules.map(({ subsystem, live_bytes, share }) => (
              <li key={subsystem} data-ledger-row="" className={`${ledgerGridRow} grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(8rem,16rem)_minmax(0,1fr)_5rem_7rem] sm:gap-x-4`}>
                <span className={`${ledgerText.name} min-w-0 [overflow-wrap:anywhere]`}>
                  {t(`memory.modules.${subsystem}`, { defaultValue: t("memory.other") })}
                </span>
                <div className="col-span-full row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                  {share != null && <MeterBar tone="memory" percent={share * 100} />}
                </div>
                <span className={`${ledgerText.secondaryReading} text-right`}>
                  {share == null ? t("about.notReported") : percent.format(share)}
                </span>
                <Tooltip content={t("memory.bytes", { bytes: live_bytes.toLocaleString(i18n.language) })}>
                  <span tabIndex={0} className={`${ledgerText.reading} text-right outline-accent focus-visible:outline-2`}>
                    {formatSize(live_bytes, i18n.language)}
                  </span>
                </Tooltip>
              </li>
            ))}
          </ul>
        ) : <p className="px-3 py-5 text-sm text-muted">{t("memory.empty")}</p>}
      </LedgerFrame>
    </div>
  );
}

export function MemoryPage() {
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

  const time = snapshot ? new Date(snapshot.timestampMs) : null;

  return (
    <div data-slot="memory-snapshot" aria-busy={busy}>
      <WorkspaceFrame bar={
        <WorkbenchBar
          heading={
            <h1 className="text-sm font-semibold text-ink">
              <GuideHoverCard topic="processMemory" facts={[
                { label: t("memory.rss"), value: value(snapshot?.meta.process_rss_bytes) },
                { label: t("memory.live"), value: value(snapshot?.meta.total_live_bytes) },
              ]}>
                {t("memory.title")}
              </GuideHoverCard>
            </h1>
          }
          headingMeta={time && (
            <time dateTime={time.toISOString()} aria-label={`${t("memory.sampled")} · ${time.toLocaleString(i18n.language)}`}>
              {t("memory.sampled")} <span className="hidden sm:inline">{time.toLocaleDateString(i18n.language)}{" "}</span>
              {time.toLocaleTimeString(i18n.language, { hour12: false })}
            </time>
          )}
          actions={<InsightToolbarAction icon={RefreshCw} label={t("memory.refresh")}
            data-action="refresh-memory" disabled={busy} spinning={busy}
            onClick={() => enabled ? void query.refetch() : system.refresh()} />}
        />
      }>
        {status && (snapshot ? (
          <p role="status" className="px-3 py-3 text-sm text-muted">{t(status)}</p>
        ) : (
          <LedgerFrame label={t("memory.title")} state={{
            kind: status === "about.loading" ? "loading" : status === "memory.unavailable" ? "unavailable" : "error",
            message: t(status),
          }} />
        ))}
        {snapshot && (
          <>
            <SnapshotValues snapshot={snapshot} />
            <Subsystems modules={snapshot.modules} totalLiveBytes={snapshot.meta.total_live_bytes} />
          </>
        )}
      </WorkspaceFrame>
    </div>
  );
}
