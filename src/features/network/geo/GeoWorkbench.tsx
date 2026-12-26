import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Plus, Radar, RefreshCw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { Input } from "@/components/ui/input";
import { ScopePicker, type ScopePickerOption } from "@/components/ui/scope-picker";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useToast } from "@/components/ui/toast";
import {
  cancelGeoIpTask,
  cancelGeoSiteTask,
  deleteGeoIp,
  deleteGeoSite,
  downloadGeoIpFile,
  downloadGeoSiteFile,
  lookupGeoDomain,
  lookupGeoIp,
  refreshGeoIpByName,
  refreshGeoIpCache,
  refreshGeoSiteByName,
  refreshGeoSiteCache,
  uploadGeoIpFile,
  uploadGeoSiteFile,
} from "@/lib/api/geo";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { GeoKeyCatalogModal } from "./GeoKeyCatalogModal";
import { GeoLedgerColumns, GeoSourceCard, SOURCE_GRID, type GeoCardBusyState } from "./GeoSourceCard";
import { GeoSourceEditorModal } from "./GeoSourceEditorModal";
import { GeoLookupPanel } from "./GeoLookupPanel";
import {
  buildLookupHighlightMap,
  classifyProbeInput,
  filterAndSortGeoSources,
  sourceCardKey,
  summarizeGeoStage,
  type ActiveProbeLookup,
  type GeoIpConfig,
  type GeoProbeMode,
  type GeoSiteConfig,
  type GeoSourceEntry,
} from "./geo-workbench-model";
import {
  formatGeoApiError,
  sanitizeGeoFilename,
  triggerGeoBlobDownload,
  useGeoOverviewQuery,
} from "./useGeoWorkbench";

type EditorModalState =
  | { open: false }
  | { open: true; kind: "site"; sourceId: string | null }
  | { open: true; kind: "ip"; sourceId: string | null };

interface CatalogModalState {
  open: boolean;
  kind: "site" | "ip";
  sourceName: string | null;
  key: string | null;
}

type SourceScope = "all" | "ready" | "syncing" | "attention";

function sourceScope(entry: GeoSourceEntry, hasError: boolean): Exclude<SourceScope, "all"> {
  if (entry.task) return "syncing";
  return hasError || entry.keys === null ? "attention" : "ready";
}

export function GeoWorkbench() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const desktop = useMediaQuery("(min-width: 768px)");

  const [kindFilter, setKindFilter] = useState<"site" | "ip">("site");
  const [scope, setScope] = useState<SourceScope>("all");
  const [catalogQuery, setCatalogQuery] = useState("");
  const catalogSearchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(catalogSearchRef);

  const [params] = useSearchParams();
  const guide = params.get("guide");
  const [probeOpen, setProbeOpen] = useState(guide === "geoKeyProbe");
  useEffect(() => {
    if (guide === "geoKeyProbe") setProbeOpen(true);
  }, [guide]);
  const [probeInput, setProbeInput] = useState("");
  const [probeMode, setProbeMode] = useState<GeoProbeMode>("auto");
  const [probePending, setProbePending] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [activeLookup, setActiveLookup] = useState<ActiveProbeLookup | null>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const probeAbortRef = useRef<AbortController | null>(null);

  // Global & per-card operational state
  const [refreshingSites, setRefreshingSites] = useState(false);
  const [refreshingIps, setRefreshingIps] = useState(false);
  const [cardBusy, setCardBusy] = useState<Record<string, GeoCardBusyState>>({});
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});

  // Modals
  const [editorModal, setEditorModal] = useState<EditorModalState>({ open: false });
  const [catalogModal, setCatalogModal] = useState<CatalogModalState>({
    open: false,
    kind: "site",
    sourceName: null,
    key: null,
  });

  const query = useGeoOverviewQuery({ paused: editorModal.open });
  const data = query.data;

  useEffect(() => () => probeAbortRef.current?.abort(), []);

  const setCardBusyFlag = useCallback(
    (cardKey: string, flag: keyof GeoCardBusyState, value: boolean) => {
      setCardBusy((prev) => ({
        ...prev,
        [cardKey]: { ...(prev[cardKey] ?? {}), [flag]: value },
      }));
    },
    [],
  );

  const setCardError = useCallback((cardKey: string, message: string | null) => {
    setCardErrors((prev) => {
      if (!message) {
        if (!(cardKey in prev)) return prev;
        const next = { ...prev };
        delete next[cardKey];
        return next;
      }
      return { ...prev, [cardKey]: message };
    });
  }, []);

  const stageSummary = useMemo(
    () =>
      data
        ? summarizeGeoStage(data)
        : {
            totalSources: 0,
            enabledSources: 0,
            siteSourcesCount: 0,
            ipSourcesCount: 0,
            siteKeysCount: null,
            ipKeysCount: null,
            activeTaskCount: null,
            tasksPartiallyUnavailable: false,
          },
    [data],
  );

  const highlightMap = useMemo(
    () => buildLookupHighlightMap(activeLookup),
    [activeLookup],
  );

  const matchingSources = useMemo(
    () =>
      data
        ? filterAndSortGeoSources(data, {
            kindFilter,
            query: catalogQuery,
            highlightMap,
          })
        : [],
    [data, kindFilter, catalogQuery, highlightMap],
  );

  const visibleSources = scope === "all" ? matchingSources : matchingSources.filter((entry) =>
    sourceScope(entry, Boolean(cardErrors[sourceCardKey(entry.kind, entry.config.name)])) === scope);
  const scopeOptions: ScopePickerOption<SourceScope>[] = [
    { value: "ready", label: t("geo.toolbar.scope.ready"), statusTone: "healthy" },
    { value: "syncing", label: t("geo.toolbar.scope.syncing") },
    { value: "attention", label: t("geo.toolbar.scope.attention"), statusTone: "degraded" },
  ];
  const kindFilterOptions = (["site", "ip"] as const).map((value) => ({
    value,
    label: desktop && data
      ? `${t(`geo.kind.${value}`)} (${value === "site" ? stageSummary.siteSourcesCount : stageSummary.ipSourcesCount})`
      : t(`geo.kind.${value}`),
  }));

  const handleProbeSubmit = useCallback(
    async (overrideQuery?: string, overrideMode?: GeoProbeMode) => {
      const targetRaw = overrideQuery ?? probeInput;
      const mode = overrideMode ?? probeMode;
      const classified = classifyProbeInput(targetRaw, mode);

      if (classified.resolvedKind === "invalid") {
        setProbeError(
          mode === "domain"
            ? t("geo.probe.invalidDomain")
            : mode === "ip"
              ? t("geo.probe.invalidIp")
              : t("geo.probe.invalidAuto"),
        );
        return;
      }

      probeAbortRef.current?.abort();
      const controller = new AbortController();
      probeAbortRef.current = controller;
      setProbeError(null);
      setProbePending(true);

      try {
        if (classified.resolvedKind === "domain") {
          const hits = await lookupGeoDomain(classified.normalized, controller.signal);
          if (controller.signal.aborted) return;
          setActiveLookup({ kind: "site", query: classified.normalized, hits });
        } else {
          const hits = await lookupGeoIp(classified.normalized, controller.signal);
          if (controller.signal.aborted) return;
          setActiveLookup({ kind: "ip", query: classified.normalized, hits });
        }
      } catch {
        if (controller.signal.aborted) return;
        setProbeError(t("geo.probe.lookupFailed"));
      } finally {
        if (probeAbortRef.current === controller) {
          probeAbortRef.current = null;
          setProbePending(false);
        }
      }
    },
    [probeInput, probeMode, t],
  );

  const handleClearProbe = useCallback(() => {
    probeAbortRef.current?.abort();
    probeAbortRef.current = null;
    setProbePending(false);
    setProbeInput("");
    setProbeError(null);
    setActiveLookup(null);
  }, []);

  const handleRefreshAllSites = useCallback(async () => {
    if (refreshingSites) return;
    setRefreshingSites(true);
    const result = await refreshGeoSiteCache();
    setRefreshingSites(false);
    if (result.kind === "success") {
      notify(t("geo.toast.refreshAllSiteStarted"), "success");
    } else {
      notify(formatGeoApiError(t, result.error), "error");
    }
  }, [refreshingSites, notify, t]);

  const handleRefreshAllIps = useCallback(async () => {
    if (refreshingIps) return;
    setRefreshingIps(true);
    const result = await refreshGeoIpCache();
    setRefreshingIps(false);
    if (result.kind === "success") {
      notify(t("geo.toast.refreshAllIpStarted"), "success");
    } else {
      notify(formatGeoApiError(t, result.error), "error");
    }
  }, [refreshingIps, notify, t]);

  const handleRefreshSource = useCallback(
    async (entry: GeoSourceEntry) => {
      const cardKey = sourceCardKey(entry.kind, entry.config.name);
      setCardBusyFlag(cardKey, "refreshing", true);
      setCardError(cardKey, null);
      const result =
        entry.kind === "site"
          ? await refreshGeoSiteByName(entry.config.name)
          : await refreshGeoIpByName(entry.config.name);
      setCardBusyFlag(cardKey, "refreshing", false);
      if (result.kind === "success") {
        notify(t("geo.toast.refreshSourceStarted", { name: entry.config.name }), "success");
      } else if (result.kind === "conflict") {
        notify(t("geo.toast.taskAlreadyRunning", { name: entry.config.name }), "info");
      } else {
        const message = formatGeoApiError(t, result.error);
        setCardError(cardKey, message);
        notify(message, "error");
      }
    },
    [setCardBusyFlag, setCardError, notify, t],
  );

  const handleCancelTask = useCallback(
    async (entry: GeoSourceEntry) => {
      const id = entry.config.id;
      if (!id) return;
      const cardKey = sourceCardKey(entry.kind, entry.config.name);
      setCardBusyFlag(cardKey, "cancelling", true);
      setCardError(cardKey, null);
      const result =
        entry.kind === "site" ? await cancelGeoSiteTask(id) : await cancelGeoIpTask(id);
      setCardBusyFlag(cardKey, "cancelling", false);
      if (result.kind === "success") {
        notify(t("geo.toast.taskCancelled", { name: entry.config.name }), "info");
      } else {
        const message = formatGeoApiError(t, result.error);
        setCardError(cardKey, message);
        notify(message, "error");
      }
    },
    [setCardBusyFlag, setCardError, notify, t],
  );

  const handleUploadFile = useCallback(
    async (entry: GeoSourceEntry, file: File) => {
      const cardKey = sourceCardKey(entry.kind, entry.config.name);
      if (!file.size) {
        setCardError(cardKey, t("geo.errors.invalidFile"));
        return;
      }
      setCardBusyFlag(cardKey, "uploading", true);
      setCardError(cardKey, null);
      const result =
        entry.kind === "site"
          ? await uploadGeoSiteFile(entry.config.name, file)
          : await uploadGeoIpFile(entry.config.name, file);
      setCardBusyFlag(cardKey, "uploading", false);
      if (result.kind === "success") {
        notify(t("geo.toast.uploaded", { name: entry.config.name }), "success");
      } else {
        const message = formatGeoApiError(t, result.error);
        setCardError(cardKey, message);
        notify(message, "error");
      }
    },
    [setCardBusyFlag, setCardError, notify, t],
  );

  const handleDownloadFile = useCallback(
    async (entry: GeoSourceEntry, file: "dat" | "snapshot") => {
      const id = entry.config.id;
      if (!id) return;
      const cardKey = sourceCardKey(entry.kind, entry.config.name);
      const busyFlag = file === "dat" ? "downloadingDat" : "downloadingSnapshot";
      setCardBusyFlag(cardKey, busyFlag, true);
      setCardError(cardKey, null);

      try {
        const result =
          entry.kind === "site"
            ? await downloadGeoSiteFile(id, file)
            : await downloadGeoIpFile(id, file);

        // Explicitly handle all 4 discriminated download outcomes.
        switch (result.kind) {
          case "blob": {
            const filename = sanitizeGeoFilename(entry.config.name, file);
            triggerGeoBlobDownload(result.blob, filename);
            notify(t("geo.toast.downloaded", { filename }), "success");
            break;
          }
          case "refresh-started": {
            notify(t("geo.toast.downloadRefreshStarted"), "info");
            void query.refetch();
            break;
          }
          case "task-running": {
            notify(t("geo.toast.downloadTaskRunning", { name: entry.config.name }), "info");
            void query.refetch();
            break;
          }
          case "error": {
            const message = formatGeoApiError(t, result.error);
            setCardError(cardKey, message);
            notify(message, "error");
            break;
          }
        }
      } catch (cause) {
        const message = formatGeoApiError(t, cause);
        setCardError(cardKey, message);
        notify(message, "error");
      } finally {
        setCardBusyFlag(cardKey, busyFlag, false);
      }
    },
    [setCardBusyFlag, setCardError, notify, query, t],
  );

  const handleDeleteSource = useCallback(
    async (entry: GeoSourceEntry) => {
      const id = entry.config.id;
      if (!id) return;
      const cardKey = sourceCardKey(entry.kind, entry.config.name);
      setCardBusyFlag(cardKey, "deleting", true);
      setCardError(cardKey, null);
      const result = entry.kind === "site" ? await deleteGeoSite(id) : await deleteGeoIp(id);
      setCardBusyFlag(cardKey, "deleting", false);
      if (result.kind === "success") {
        notify(t("geo.toast.sourceDeleted", { name: entry.config.name }), "success");
      } else {
        const message = formatGeoApiError(t, result.error);
        setCardError(cardKey, message);
        notify(message, "error");
      }
    },
    [setCardBusyFlag, setCardError, notify, t],
  );

  const activeEditorOriginal = useMemo<GeoSiteConfig | GeoIpConfig | null>(() => {
    if (!editorModal.open || !editorModal.sourceId || !data) return null;
    if (editorModal.kind === "site") {
      return data.sites.sources.find((s) => s.config.id === editorModal.sourceId)?.config ?? null;
    }
    return data.ips.sources.find((s) => s.config.id === editorModal.sourceId)?.config ?? null;
  }, [editorModal, data]);

  function openHit({ kind, name, key }: { kind: "site" | "ip"; name: string; key: string }) {
    setKindFilter(kind);
    setScope("all");
    setCatalogQuery("");
    setCatalogModal({ open: true, kind, sourceName: name, key });
    requestAnimationFrame(() => {
      const row = rowsRef.current?.querySelector(
        `[data-kind="${kind}"][data-source-name="${CSS.escape(name)}"]`,
      );
      row?.scrollIntoView({ block: "nearest" });
    });
  }

  const isFiltered = Boolean(catalogQuery.trim() || scope !== "all");
  const searchLabel = t("geo.toolbar.searchPlaceholder");
  const createLabel = t("geo.toolbar.addSource");

  return (
    <WorkspaceFrame bar={
      <WorkbenchBar
        views={<WorkbenchViewTabs label={t("geo.toolbar.filterKindLabel")} items={kindFilterOptions}
          value={kindFilter} onChange={setKindFilter} />}
        scope={<ScopePicker label={t("geo.toolbar.scope.label")} value={scope} options={scopeOptions} onChange={setScope}
          all={{ value: "all", label: t("geo.toolbar.scope.all") }} />}
        search={<Input size="sm" ref={catalogSearchRef} id="geo-catalog-search" type="search" aria-label={searchLabel}
          value={catalogQuery} placeholder={searchLabel} onChange={(event) => setCatalogQuery(event.target.value)}
          leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />}
          trailing={<kbd aria-hidden="true" className="hidden font-mono text-xs sm:inline">{"/"}</kbd>} />}
        heading={<h1 className="text-sm font-semibold text-ink">
          <GuideHoverCard topic="geoRulesets" facts={[
            { label: t("geo.stage.siteKeys"), value: stageSummary.siteKeysCount ?? t("geo.stage.cacheUnavailable") },
            { label: t("geo.stage.ipKeys"), value: stageSummary.ipKeysCount ?? t("geo.stage.cacheUnavailable") },
            { label: t("geo.stage.activeSources"), value: `${stageSummary.enabledSources}/${stageSummary.totalSources}` },
          ]}>
            {t("geo.title")}
          </GuideHoverCard>
        </h1>}
        headingMeta={data && <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("geo.stage.activeSources")} {stageSummary.enabledSources}/{stageSummary.totalSources}</span>
          <span>{stageSummary.activeTaskCount === null ? t("geo.stage.tasksUnavailable")
            : `${t("geo.stage.activeTasks")} ${stageSummary.activeTaskCount}${stageSummary.tasksPartiallyUnavailable ? "+" : ""}`}</span>
        </div>}
        tools={<>
          <Button type="button" variant={probeOpen ? "subtle" : "secondary"} size="sm"
            aria-expanded={probeOpen} onClick={() => setProbeOpen((open) => !open)}>
            <Radar className="size-3.5" aria-hidden="true" />{t("geo.probe.title")}
          </Button>
          <Button type="button" variant="ghost" size="sm" data-action="open-key-catalog"
            onClick={() => setCatalogModal({ open: true, kind: kindFilter, sourceName: null, key: null })}>
            <BookOpen className="size-3.5" aria-hidden="true" />{t("geo.toolbar.browseKeys")}
          </Button>
        </>}
        actions={<>
          <Button type="button" variant="secondary" size="sm" data-action="sync-geo-libraries"
            disabled={refreshingSites || refreshingIps}
            onClick={() => { void handleRefreshAllSites(); void handleRefreshAllIps(); }}>
            <RefreshCw className="size-3.5" aria-hidden="true" />{t("geo.stage.refreshAll")}
          </Button>
          <Button type="button" variant="primary" size="sm"
            onClick={() => setEditorModal({ open: true, kind: kindFilter, sourceId: null })}>
            <Plus className="size-3.5" aria-hidden="true" />{createLabel}
          </Button>
        </>}
      />
    }>
      <div data-slot="geo-workbench" className="@container/geo-ledger min-w-0">
        {guide === "geoLibrarySync" && (
          <div className="flex items-center gap-1 border-b border-hairline px-4 py-2 text-xs text-muted sm:px-5">
            <GuideHoverCard
              topic="geoLibrarySync"
              facts={[
                { label: t("geo.stage.activeSources"), value: `${stageSummary.enabledSources}/${stageSummary.totalSources}` },
                {
                  label: t("geo.stage.activeTasks"),
                  value: stageSummary.activeTaskCount === null
                    ? t("geo.stage.tasksUnavailable")
                    : `${stageSummary.activeTaskCount}${stageSummary.tasksPartiallyUnavailable ? "+" : ""}`,
                },
              ]}
            >
              {t("guide.geoLibrarySync.title")}
            </GuideHoverCard>
          </div>
        )}
        {probeOpen && (
          <GeoLookupPanel probeInput={probeInput} probeMode={probeMode} probePending={probePending}
            probeError={probeError} activeLookup={activeLookup}
            onProbeInputChange={(next) => { setProbeInput(next); setProbeError(null); }}
            onProbeModeChange={(next) => { setProbeMode(next); setProbeError(null); }}
            onProbeSubmit={(value, mode) => void handleProbeSubmit(value, mode)}
            onClearProbe={handleClearProbe} onSelectHit={openHit} />
        )}

        <LedgerFrame label={t("geo.title")} header={<GeoLedgerColumns />}
          headerClassName={`${SOURCE_GRID} hidden @min-[650px]/geo-ledger:grid`}
          state={query.isPending && !data ? { kind: "loading", message: t("geo.loading") }
            : query.isError && !data ? { kind: "error", message: t("geo.errorTitle"),
                action: <Button type="button" size="xs" onClick={() => void query.refetch()}>{t("common.retry")}</Button> }
            : visibleSources.length === 0 ? {
                kind: isFiltered ? "filteredEmpty" : "unconfigured",
                message: t(isFiltered ? "geo.catalog.emptyFilteredTitle" : "geo.catalog.emptyTitle"),
                action: isFiltered ? (
                  <Button type="button" size="xs" onClick={() => { setScope("all"); setCatalogQuery(""); }}>
                    {t("geo.catalog.clearFilter")}
                  </Button>
                ) : undefined,
              } : undefined}>
          <div ref={rowsRef}>
            {visibleSources.map((entry) => {
              const cardKey = sourceCardKey(entry.kind, entry.config.name);
              const matchedKeys = highlightMap.bySourceKey.get(cardKey) ?? [];
              return (
                <GeoSourceCard
                  key={entry.config.id ?? cardKey}
                  entry={entry}
                  matchedKeys={matchedKeys}
                  busy={cardBusy[cardKey] ?? {}}
                  errorMessage={cardErrors[cardKey] ?? null}
                  onDismissError={() => setCardError(cardKey, null)}
                  onRefresh={(target) => void handleRefreshSource(target)}
                  onCancelTask={(target) => void handleCancelTask(target)}
                  onUploadFile={(target, file) => void handleUploadFile(target, file)}
                  onDownloadFile={(target, file) => void handleDownloadFile(target, file)}
                  onEdit={(target) =>
                    setEditorModal({
                      open: true,
                      kind: target.kind,
                      sourceId: target.config.id ?? null,
                    })
                  }
                  onDelete={(target) => void handleDeleteSource(target)}
                  onInspectKey={(target, key) =>
                    setCatalogModal({
                      open: true,
                      kind: target.kind,
                      sourceName: target.config.name,
                      key,
                    })
                  }
                />
              );
            })}
          </div>
        </LedgerFrame>
      </div>

      <GeoKeyCatalogModal
        open={catalogModal.open}
        initialKind={catalogModal.kind}
        initialSourceName={catalogModal.sourceName}
        initialKey={catalogModal.key}
        onOpenChange={(nextOpen) =>
          setCatalogModal((prev) => ({ ...prev, open: nextOpen }))
        }
      />

      <GeoSourceEditorModal
        open={editorModal.open}
        kind={editorModal.open ? editorModal.kind : "site"}
        original={activeEditorOriginal}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setEditorModal({ open: false });
        }}
        onReload={async () => {
          await query.refetch();
        }}
      />
    </WorkspaceFrame>
  );
}
