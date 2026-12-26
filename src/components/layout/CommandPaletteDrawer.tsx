import { lazy, Suspense, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowUpRight, BookOpen, ChevronRight, Compass, Monitor, Search } from "lucide-react";
import { TerminalIcon } from "@/components/icons/TerminalIcon";
import { useGlobalTerminal } from "@/features/terminal/GlobalTerminalProvider";
import { useTranslation } from "react-i18next";
import { buildDeviceRows } from "@/features/devices/devices-model";
import { useDevicesQuery } from "@/features/devices/useDevicesQuery";
import { filterDevices, sortDevices } from "@/lib/domain/devices";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { useDomainTrace } from "@/features/diagnostics/useDomainTrace";
import { Button } from "@/components/ui/button";
import { TraceResult } from "@/features/diagnostics/DomainTraceDrawer";
import { looksLikeDomain, normalizeDomainInput, type OverviewSnapshot } from "@/lib/domain/overview";
import { buildGuideLink, guides, searchGuideTopics, type GuideTopic } from "@/lib/guide/registry";
import { formatBitRateInline } from "@/lib/utils";
import { ALL_SECTIONS, flattenSearchableRoutes, type SearchableRouteItem } from "@/router/routes";

const DeviceModal = lazy(() => import("@/features/devices/DeviceModal").then(({ DeviceModal }) => ({ default: DeviceModal })));

const QUICK_TRACE_SAMPLES = ["netflix.com", "github.com", "bilibili.com"] as const;
const ALL_SEARCHABLE_ROUTES = flattenSearchableRoutes();

export function CommandPaletteDrawer({ data, onClose }: {
  data?: OverviewSnapshot;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { show: showTerminal } = useGlobalTerminal();
  const [query, setQuery] = useState("");
  const trace = useDomainTrace(data);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>();
  const devicesQuery = useDevicesQuery({ paused: true });
  const { data: directory, isPending: devicesPending } = devicesQuery;
  const selectedDevice = directory?.devices.find(({ id }) => id === selectedDeviceId);
  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const queryIsDomain = looksLikeDomain(trimmedQuery);
  const activeTraceDomain = queryIsDomain ? normalizeDomainInput(trimmedQuery) : null;

  const filteredRoutes = useMemo<readonly SearchableRouteItem[]>(() => {
    if (!normalizedQuery) {
      return ALL_SECTIONS.map((section) => ({
        id: section.id,
        path: section.subRoutes?.[0]?.path ?? section.path,
        labelKey: section.labelKey,
        icon: section.icon,
        capability: section.capability,
        searchKeywords: section.searchKeywords,
      }));
    }
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    return ALL_SEARCHABLE_ROUTES.filter((route) => {
      const label = [
        t(route.labelKey, { lng: "zh-CN" }),
        t(route.labelKey, { lng: "en-US" }),
        route.parentLabelKey ? t(route.parentLabelKey, { lng: "zh-CN" }) : "",
        route.parentLabelKey ? t(route.parentLabelKey, { lng: "en-US" }) : "",
        route.capability ?? "",
        ...route.searchKeywords,
      ]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => label.includes(term));
    });
  }, [normalizedQuery, t]);

  const filteredDevices = useMemo(() => {
    if (!directory) return [];
    return normalizedQuery
      ? filterDevices(directory.devices, { keyword: normalizedQuery })
      : sortDevices(directory.devices, "traffic").slice(0, 4);
  }, [directory, normalizedQuery]);
  const terminalMatch = [t("containers.terminal.title", { lng: "zh-CN" }),
    t("containers.terminal.title", { lng: "en-US" }), ...guides.routerHostPty.keywords]
    .join(" ").toLowerCase();
  const showTerminalResult = normalizedQuery.split(/\s+/).every((term) => terminalMatch.includes(term));

  function openTerminal() {
    onClose();
    showTerminal();
  }

  const matches = useMemo(() => searchGuideTopics(query, t), [query, t]);

  function go(path: string) {
    onClose();
    void navigate(path);
  }

  function openGuide(topic: GuideTopic) {
    // HashRouter adds the leading hash itself.
    go(buildGuideLink(topic).slice(1));
  }

  if (selectedDevice && directory) {
    const nowMs = devicesQuery.dataUpdatedAt;
    const [row] = buildDeviceRows([selectedDevice], directory.trafficAvailable, nowMs);
    return (
      <Suspense fallback={null}>
        <DeviceModal key={selectedDevice.id} open mode="inspect" row={row!} nowMs={nowMs}
          networks={directory.networks ?? []} tags={directory.tags ?? []}
          onOpenChange={(open) => { if (!open) setSelectedDeviceId(undefined); }}
          onReload={async () => { await devicesQuery.refetch({ throwOnError: true }); }} />
      </Suspense>
    );
  }

  const guideResults = matches.length > 0 ? (
    <div className="space-y-1">
      <h3 className="flex items-center justify-between px-1 text-xs font-medium text-muted">
        {t("command.guidesGroup")}
        <span className="tabular-nums">{matches.length}</span>
      </h3>
      <div className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline">
        {matches.map((topic) => (
          <button
            key={topic}
            type="button"
            onClick={() => openGuide(topic)}
            className="group flex w-full cursor-pointer items-start gap-2.5 bg-surface px-3 py-2.5 text-left outline-accent transition-colors hover:bg-surface-subtle/70 focus-visible:-outline-offset-2 focus-visible:outline-2"
          >
            <BookOpen className="mt-0.5 size-4 shrink-0 text-accent" strokeWidth={1.6} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="text-[0.8125rem] font-medium">{t(`guide.${topic}.title`)}</span>
                <span className="text-[0.6875rem] text-muted">{t(`guide.${guides[topic].category}`)}</span>
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                {t(`guide.${topic}.description`)}
              </span>
            </span>
            <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-hint group-hover:text-accent" />
          </button>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <ResponsiveDrawer
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t("command.title")}
      subtitle={t("command.subtitle")}
      closeLabel={t("command.close")}
    >
      <div className="space-y-3.5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            autoFocus
            value={query}
            aria-label={t("command.triggerLabel")}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && normalizedQuery) {
                if (activeTraceDomain) {
                  trace.run(activeTraceDomain);
                } else if (showTerminalResult) {
                  openTerminal();
                } else if (matches[0]) {
                  openGuide(matches[0]);
                } else if (filteredRoutes[0]) {
                  go(filteredRoutes[0].path);
                } else if (filteredDevices[0]) {
                  setSelectedDeviceId(filteredDevices[0].id);
                }
              }
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              trace.run(__VISTA_MOCK__ ? e.target.value : "");
            }}
            placeholder={t("command.placeholder")}
            className="h-9 w-full rounded-[var(--radius-control)] border border-hairline bg-surface pr-3 pl-8 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        {showTerminalResult && (
          <Button type="button" variant="secondary" size="sm" data-action="open-terminal-command" onClick={openTerminal}>
            <TerminalIcon className="size-4 text-accent" />
            {t("containers.terminal.title")}
          </Button>
        )}

        {data && activeTraceDomain ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="min-w-0 text-xs font-medium text-muted [overflow-wrap:anywhere]">
                {t(data.capture ? "overview.capture.trace" : "command.traceAction", { domain: activeTraceDomain })}
              </span>
              {!__VISTA_MOCK__ ? <Button size="xs" variant="secondary" onClick={() => trace.run(activeTraceDomain)}>
                {t("trace.run")}
              </Button> : null}
            </div>
            <TraceResult trace={trace} compact />
          </div>
        ) : data && !normalizedQuery ? (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted">{t("command.traceSectionTitle")}</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TRACE_SAMPLES.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setQuery(sample);
                    trace.run(sample);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-badge)] border border-hairline bg-surface-subtle/70 px-2 py-1 font-mono text-xs font-medium text-ink transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                >
                  <Compass className="h-3.5 w-3.5 text-accent" />
                  <span>{sample}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {normalizedQuery ? guideResults : null}
        {filteredRoutes.length > 0 ? (
          <div className="space-y-1">
            <p className="px-1 text-xs font-medium text-muted">{t("command.pagesGroup")}</p>
            <div className="divide-y divide-hairline overflow-hidden rounded-[var(--radius-card)] border border-hairline">
              {filteredRoutes.map((route) => {
                const Icon = route.icon;
                return (
                  <button
                    key={route.id}
                    type="button"
                    onClick={() => go(route.path)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 bg-surface px-3 py-2 text-left text-[0.8125rem] font-medium text-ink transition-colors hover:bg-surface-subtle/70"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.5} />
                      <span className="truncate">{t(route.labelKey)}</span>
                      {route.parentLabelKey && route.parentLabelKey !== route.labelKey ? (
                        <span className="shrink-0 text-xs font-normal text-muted">
                          · {t(route.parentLabelKey)}
                        </span>
                      ) : null}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted" />
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {filteredDevices.length > 0 ? (
          <div className="space-y-1">
            <p className="px-1 text-xs font-medium text-muted">{t("command.devicesGroup")}</p>
            <div className="divide-y divide-hairline overflow-hidden rounded-[var(--radius-card)] border border-hairline">
              {filteredDevices.map((device) => (
                <button
                  key={device.id}
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setSelectedDeviceId(device.id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-subtle/70"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Monitor className="size-4 shrink-0 text-muted" strokeWidth={1.6} aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="truncate text-[0.8125rem] font-medium text-ink">{device.name}</p>
                      <p className="truncate font-mono text-xs text-muted tabular-nums">
                        {device.ipv4 ?? device.ipv6[0] ?? device.mac ?? device.ifaceName}
                      </p>
                    </div>
                  </div>
                  {device.downloadBps !== null && device.uploadBps !== null && (
                    <span className="shrink-0 font-mono text-xs font-medium text-muted tabular-nums">
                      {formatBitRateInline(device.downloadBps + device.uploadBps)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {!normalizedQuery ? guideResults : null}

        {!devicesPending && !activeTraceDomain && !showTerminalResult && !matches.length && filteredRoutes.length === 0 && filteredDevices.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">{t("command.noResults")}</p>
        ) : null}
      </div>
    </ResponsiveDrawer>
  );
}
