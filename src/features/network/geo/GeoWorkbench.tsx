import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Plus, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageStateCard } from "@/components/ui/page-state";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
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
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { GeoKeyCatalogModal } from "./GeoKeyCatalogModal";
import { GeoLedgerColumns, GeoSourceCard, type GeoCardBusyState } from "./GeoSourceCard";
import { GeoSourceEditorModal } from "./GeoSourceEditorModal";
import { GeoStage } from "./GeoStage";
import {
  buildLookupHighlightMap,
  classifyProbeInput,
  filterAndSortGeoSources,
  sourceCardKey,
  summarizeGeoStage,
  type ActiveProbeLookup,
  type GeoCatalogKindFilter,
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

export function GeoWorkbench() {
  const { t } = useTranslation();
  const { notify } = useToast();

  const [kindFilter, setKindFilter] = useState<GeoCatalogKindFilter>("all");
  const [catalogQuery, setCatalogQuery] = useState("");
  const catalogSearchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(catalogSearchRef);

  // Live ProbeBar state
  const [probeInput, setProbeInput] = useState("");
  const [probeMode, setProbeMode] = useState<GeoProbeMode>("auto");
  const [probePending, setProbePending] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [activeLookup, setActiveLookup] = useState<ActiveProbeLookup | null>(null);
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

  const visibleSources = useMemo(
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

  const kindFilterOptions = useMemo<SegmentedOption<GeoCatalogKindFilter>[]>(
    () => [
      { value: "all", label: `${t("geo.kind.all")} (${stageSummary.totalSources})` },
      { value: "site", label: `${t("geo.kind.site")} (${stageSummary.siteSourcesCount})` },
      { value: "ip", label: `${t("geo.kind.ip")} (${stageSummary.ipSourcesCount})` },
    ],
    [t, stageSummary.totalSources, stageSummary.siteSourcesCount, stageSummary.ipSourcesCount],
  );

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

  if (query.isPending && !data) {
    return <PageStateCard kind="loading" description={t("geo.loading")} />;
  }

  if (query.isError && !data) {
    return (
      <PageStateCard
        kind="error"
        title={t("geo.errorTitle")}
        description={t("geo.errorDesc")}
        retryLabel={t("common.retry")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const isFilteredEmpty = visibleSources.length === 0 && stageSummary.totalSources > 0;

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
      <section
        data-slot="geo-workbench"
        className="@container/geo rounded-card border border-hairline bg-surface shadow-card"
      >
        <GeoStage
          summary={stageSummary}
          probeInput={probeInput}
          probeMode={probeMode}
          probePending={probePending}
          probeError={probeError}
          activeLookup={activeLookup}
          refreshingSites={refreshingSites}
          refreshingIps={refreshingIps}
          onProbeInputChange={(next) => {
            setProbeInput(next);
            if (probeError) setProbeError(null);
          }}
          onProbeModeChange={(next) => {
            setProbeMode(next);
            if (probeError) setProbeError(null);
          }}
          onProbeSubmit={(overrideQuery, overrideMode) =>
            void handleProbeSubmit(overrideQuery, overrideMode)
          }
          onClearProbe={handleClearProbe}
          onRefreshAllSites={() => void handleRefreshAllSites()}
          onRefreshAllIps={() => void handleRefreshAllIps()}
          onSelectHit={({ kind, name, key }) =>
            setCatalogModal({ open: true, kind, sourceName: name, key })
          }
        />

        {/* Source Catalog Filter & Creation Bar */}
        <div
          data-slot="geo-catalog-toolbar"
          className="grid min-w-0 gap-2 border-b border-hairline px-3 py-2 sm:px-5 @min-[56rem]/geo:grid-cols-[minmax(0,1fr)_auto] @min-[56rem]/geo:items-center"
        >
          <div className="grid min-w-0 items-center gap-2 @min-[37rem]/geo:grid-cols-[auto_minmax(15rem,1fr)]">
            <SegmentedControl
              options={kindFilterOptions}
              value={kindFilter}
              onChange={setKindFilter}
              ariaLabel={t("geo.toolbar.filterKindLabel")}
              size="xs"
            />

            <Input
              ref={catalogSearchRef}
              id="geo-catalog-search"
              type="search"
              aria-label={t("geo.toolbar.searchPlaceholder")}
              value={catalogQuery}
              placeholder={t("geo.toolbar.searchPlaceholder")}
              onChange={(event) => setCatalogQuery(event.currentTarget.value)}
              className="w-full"
              leading={<Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />}
              trailing={
                catalogQuery ? (
                  <button
                    type="button"
                    aria-label={t("geo.probe.clear")}
                    onClick={() => setCatalogQuery("")}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-badge text-hint hover:bg-surface-subtle hover:text-ink"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <kbd
                    aria-hidden="true"
                    className="hidden h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-badge border border-hairline bg-surface-subtle px-1 font-mono text-[0.625rem] leading-none text-hint sm:inline-flex"
                  >
                    /
                  </kbd>
                )
              }
            />
          </div>

          <div className="grid max-w-full grid-flow-col auto-cols-max items-center gap-1.5 sm:gap-2">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-action="open-key-catalog"
              onClick={() =>
                setCatalogModal({
                  open: true,
                  kind: kindFilter === "ip" ? "ip" : "site",
                  sourceName: null,
                  key: null,
                })
              }
            >
              <BookOpen className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("geo.toolbar.browseKeys")}</span>
            </Button>

            <Button
              type="button"
              variant="primary"
              size="xs"
              aria-label={t("geo.toolbar.addSite")}
              data-action="create-geosite"
              onClick={() => setEditorModal({ open: true, kind: "site", sourceId: null })}
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span className="sm:hidden">{t("geo.kind.site")}</span>
              <span className="hidden sm:inline">{t("geo.toolbar.addSite")}</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="xs"
              aria-label={t("geo.toolbar.addIp")}
              data-action="create-geoip"
              onClick={() => setEditorModal({ open: true, kind: "ip", sourceId: null })}
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span className="sm:hidden">{t("geo.kind.ip")}</span>
              <span className="hidden sm:inline">{t("geo.toolbar.addIp")}</span>
            </Button>
          </div>
        </div>

        <div data-slot="geo-catalog-matrix" className="bg-surface-subtle/20 p-3 sm:px-4 lg:px-5">
          <Card padding="none" className="@container/geo-ledger min-w-0 overflow-hidden">
            {visibleSources.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 py-12 text-center">
                <p className="text-sm font-semibold text-ink">
                  {t(isFilteredEmpty ? "geo.catalog.emptyFilteredTitle" : "geo.catalog.emptyTitle")}
                </p>
                <p className="max-w-md text-xs text-muted">
                  {t(isFilteredEmpty ? "geo.catalog.emptyFilteredDesc" : "geo.catalog.emptyDesc")}
                </p>
                {isFilteredEmpty ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setKindFilter("all");
                      setCatalogQuery("");
                    }}
                  >
                    {t("geo.catalog.clearFilter")}
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <GeoLedgerColumns />
                <div className="divide-y divide-hairline">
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
              </>
            )}
          </Card>
        </div>
      </section>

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
    </div>
  );
}
