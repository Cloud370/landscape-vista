import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  DoorOpen,
  Plus,
  RefreshCw,
  Search,
  ShieldBan,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { PageStateCard } from "@/components/ui/page-state";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { cn } from "@/lib/utils";
import { BlacklistEditorModal } from "./BlacklistEditorModal";
import {
  BlacklistShieldCard,
  NatV4ConduitCard,
  NatV6ConduitCard,
  SecurityLedgerColumns,
} from "./ExposureConduitCards";
import { NatV4EditorModal } from "./NatV4EditorModal";
import { NatV6EditorModal } from "./NatV6EditorModal";
import { SecurityStage } from "./SecurityStage";
import type {
  FirewallBlacklistConfig,
  SecurityBlacklistEntry,
  SecurityNatV4Entry,
  SecurityNatV6Entry,
  StaticNatMappingV4Config,
  StaticNatMappingV6Config,
} from "./security-types";
import {
  buildExposureStageSummary,
  extractValidationIssues,
  filterSecurityBundle,
  SECURITY_TABS,
  type SecurityTabId,
} from "./security-workbench-model";
import {
  deleteFirewallBlacklist,
  deleteNatV4Mapping,
  deleteNatV6Mapping,
  saveBlacklistRule,
  saveNatV4Rule,
  saveNatV6Rule,
  useSecurityData,
} from "./useSecurityData";

type ActiveEditor =
  | { kind: "closed" }
  | { kind: "nat4"; original: StaticNatMappingV4Config | null }
  | { kind: "nat6"; original: StaticNatMappingV6Config | null }
  | { kind: "blacklist"; original: FirewallBlacklistConfig | null };

function SecurityLedger({
  kind, icon: Icon, iconClassName, count, title, description, emptyLabel, children,
}: {
  kind: "nat4" | "nat6" | "blacklist";
  icon: LucideIcon;
  iconClassName: string;
  count: number;
  title: string;
  description: string;
  emptyLabel: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} data-slot={`security-section-${kind}`} className="@container/security min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-3 py-1 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className={cn("size-4 shrink-0", iconClassName)} strokeWidth={1.7} aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <span className="font-mono text-xs text-hint tabular-nums">{count}</span>
          <span className="sr-only">{description}</span>
        </div>
      </div>
      {count ? (
        <>
          <SecurityLedgerColumns kind={kind} />
          <div className="divide-y divide-hairline">{children}</div>
        </>
      ) : (
        <p className="px-4 py-5 text-center text-xs text-muted">{emptyLabel}</p>
      )}
    </section>
  );
}

export function SecurityWorkbench() {
  const { t } = useTranslation();
  const { notify } = useToast();

  const {
    bundle,
    isLoading,
    isError,
    isFetching,
    refetch,
    wanLinks,
    enrolledDevices,
    contextIndex,
  } = useSecurityData();

  const sessionRef = useRef(0);
  const [allPortsOnly, setAllPortsOnly] = useState(false);
  const [activeTab, setActiveTab] = useState<SecurityTabId>("all");
  const [search, setSearch] = useState("");
  const [selectedTargetKey, setSelectedTargetKey] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useSearchShortcut(searchInputRef);
  const [editor, setEditorState] = useState<ActiveEditor>({ kind: "closed" });
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());

  const setEditor = useCallback((next: ActiveEditor) => {
    sessionRef.current += 1;
    setEditorState(next);
  }, []);

  function closeEditor(open: boolean) {
    if (!open && editor.kind !== "closed") {
      sessionRef.current += 1;
      setEditorState((current) => current === editor ? { kind: "closed" } : current);
    }
  }

  const stageSummary = useMemo(
    () => (bundle ? buildExposureStageSummary(bundle, contextIndex) : null),
    [bundle, contextIndex],
  );

  // If the selected target disappears after edits/deletes, clear the target filter cleanly.
  const effectiveTargetKey = useMemo(() => {
    if (!selectedTargetKey || !stageSummary) return null;
    return stageSummary.exposedTargets.some((item) => item.key === selectedTargetKey)
      ? selectedTargetKey
      : null;
  }, [selectedTargetKey, stageSummary]);

  const activeTargetLabel = useMemo(() => {
    if (!effectiveTargetKey || !stageSummary) return null;
    const target = stageSummary.exposedTargets.find((item) => item.key === effectiveTargetKey);
    if (!target) return null;
    if (target.kind === "local") return t("networkSecurity.common.routerLocal");
    if (target.label) return target.label;
    if (target.address) return target.address;
    if (target.deviceId) return t("networkSecurity.common.unknownDevice", { id: target.deviceId.slice(0, 8) });
    return target.key;
  }, [effectiveTargetKey, stageSummary, t]);

  const filtered = useMemo(
    () =>
      bundle
        ? filterSecurityBundle(bundle, contextIndex, {
            tab: activeTab,
            search,
            targetKey: effectiveTargetKey,
            activeAllPortsOnly: allPortsOnly,
          })
        : null,
    [bundle, contextIndex, activeTab, search, effectiveTargetKey, allPortsOnly],
  );

  const tabOptions = useMemo<SegmentedOption<SecurityTabId>[]>(
    () => SECURITY_TABS.map((tab) => ({ value: tab, label: t(`networkSecurity.tabs.${tab}`) })),
    [t],
  );

  const markBusy = useCallback((id: string, active: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (active) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const handleToggleTarget = useCallback((targetKey: string) => {
    setAllPortsOnly(false);
    setSelectedTargetKey((prev) => (prev === targetKey ? null : targetKey));
    setActiveTab((prev) => (prev === "blacklist" ? "all" : prev));
  }, []);

  const handleSelectTab = useCallback((tab: SecurityTabId) => {
    setAllPortsOnly(false);
    setActiveTab(tab);
    if (tab === "blacklist") setSelectedTargetKey(null);
  }, []);

  const handleRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  const handleReload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleToggleNatV4 = useCallback(
    async (entry: SecurityNatV4Entry) => {
      const id = entry.config.id;
      if (!id) return;
      const callSession = sessionRef.current;
      const nextEnable = !entry.config.enable;
      markBusy(id, true);
      try {
        const result = await saveNatV4Rule(entry.config, {
          ...entry.config,
          enable: nextEnable,
        });
        if (result.kind === "success") {
          notify(
            t(nextEnable ? "networkSecurity.toast.enabled" : "networkSecurity.toast.disabled"),
            "success",
          );
        } else if (result.kind === "validation") {
          if (sessionRef.current === callSession && editor.kind === "closed") {
            setEditor({ kind: "nat4", original: entry.config });
          }
          notify(t("networkSecurity.editor.validation.generic"), "error");
        } else if (result.kind === "stale") {
          notify(t("networkSecurity.toast.stale"), "error");
        } else if (result.kind === "conflict") {
          notify(t("networkSecurity.toast.conflict"), "error");
        } else {
          notify(t("networkSecurity.toast.error"), "error");
        }
      } finally {
        markBusy(id, false);
      }
    },
    [editor.kind, markBusy, notify, setEditor, t],
  );

  const handleDeleteNatV4 = useCallback(
    async (entry: SecurityNatV4Entry) => {
      const id = entry.config.id;
      if (!id) return;
      markBusy(id, true);
      try {
        const result = await deleteNatV4Mapping(id);
        if (result.kind === "success") {
          notify(t("networkSecurity.toast.deleted"), "success");
        } else {
          notify(t("networkSecurity.toast.error"), "error");
        }
      } finally {
        markBusy(id, false);
      }
    },
    [markBusy, notify, t],
  );

  const handleToggleNatV6 = useCallback(
    async (entry: SecurityNatV6Entry) => {
      const id = entry.config.id;
      if (!id) return;
      const callSession = sessionRef.current;
      const nextEnable = !entry.config.enable;
      markBusy(id, true);
      try {
        const result = await saveNatV6Rule(entry.config, {
          ...entry.config,
          enable: nextEnable,
        });
        if (result.kind === "success") {
          notify(
            t(nextEnable ? "networkSecurity.toast.enabled" : "networkSecurity.toast.disabled"),
            "success",
          );
        } else if (result.kind === "validation") {
          const issues = extractValidationIssues(result.error);
          if (sessionRef.current === callSession && editor.kind === "closed") {
            setEditor({ kind: "nat6", original: entry.config });
          }
          notify(
            t(
              issues.includes("local_all_ports")
                ? "networkSecurity.editor.validation.localAllPorts"
                : "networkSecurity.editor.validation.generic",
            ),
            "error",
          );
        } else if (result.kind === "stale") {
          notify(t("networkSecurity.toast.stale"), "error");
        } else if (result.kind === "conflict") {
          notify(t("networkSecurity.toast.conflict"), "error");
        } else {
          notify(t("networkSecurity.toast.error"), "error");
        }
      } finally {
        markBusy(id, false);
      }
    },
    [editor.kind, markBusy, notify, setEditor, t],
  );

  const handleDeleteNatV6 = useCallback(
    async (entry: SecurityNatV6Entry) => {
      const id = entry.config.id;
      if (!id) return;
      markBusy(id, true);
      try {
        const result = await deleteNatV6Mapping(id);
        if (result.kind === "success") {
          notify(t("networkSecurity.toast.deleted"), "success");
        } else {
          notify(t("networkSecurity.toast.error"), "error");
        }
      } finally {
        markBusy(id, false);
      }
    },
    [markBusy, notify, t],
  );

  const handleToggleBlacklist = useCallback(
    async (entry: SecurityBlacklistEntry) => {
      const id = entry.config.id;
      if (!id) return;
      const nextEnable = !entry.config.enable;
      markBusy(id, true);
      try {
        const result = await saveBlacklistRule(entry.config, {
          ...entry.config,
          enable: nextEnable,
        });
        if (result.kind === "success") {
          notify(
            t(nextEnable ? "networkSecurity.toast.enabled" : "networkSecurity.toast.disabled"),
            "success",
          );
        } else if (result.kind === "stale") {
          notify(t("networkSecurity.toast.stale"), "error");
        } else if (result.kind === "conflict") {
          notify(t("networkSecurity.toast.conflict"), "error");
        } else {
          notify(t("networkSecurity.toast.error"), "error");
        }
      } finally {
        markBusy(id, false);
      }
    },
    [markBusy, notify, t],
  );

  const handleDeleteBlacklist = useCallback(
    async (entry: SecurityBlacklistEntry) => {
      const id = entry.config.id;
      if (!id) return;
      markBusy(id, true);
      try {
        const result = await deleteFirewallBlacklist(id);
        if (result.kind === "success") {
          notify(t("networkSecurity.toast.deleted"), "success");
        } else {
          notify(t("networkSecurity.toast.error"), "error");
        }
      } finally {
        markBusy(id, false);
      }
    },
    [markBusy, notify, t],
  );

  if (isLoading && !bundle) {
    return <PageStateCard kind="loading" description={t("networkSecurity.loading")} />;
  }

  if (isError || !bundle || !stageSummary || !filtered) {
    return (
      <PageStateCard
        kind="error"
        title={t("networkSecurity.errorTitle")}
        description={t("networkSecurity.errorDesc")}
        retryLabel={t("common.retry")}
        onRetry={handleRefresh}
      />
    );
  }

  const hasActiveFilter = search.trim().length > 0 || effectiveTargetKey !== null || allPortsOnly;
  const showNat4Section = activeTab === "all" || activeTab === "nat4";
  const showNat6Section = activeTab === "all" || activeTab === "nat6";
  const showBlacklistSection =
    (activeTab === "all" && !effectiveTargetKey) || activeTab === "blacklist";

  return (
    <div className="mx-auto w-full max-w-[110rem] px-3 py-2 pb-6 sm:px-6 lg:px-7">
      <section
        data-slot="security-workbench"
        aria-busy={isFetching}
        className="@container/security-shell overflow-hidden rounded-card border border-hairline bg-surface shadow-card"
      >
        {/* Top Exposure Posture Visual Stage */}
        <SecurityStage
          summary={stageSummary}
          activeTab={activeTab}
          allPortsOnly={allPortsOnly}
          onFilterAllPorts={() => {
            setActiveTab("nat6");
            setSearch("");
            setSelectedTargetKey(null);
            setAllPortsOnly(!allPortsOnly);
          }}
          selectedTargetKey={effectiveTargetKey}
          onSelectTab={handleSelectTab}
          onToggleTarget={handleToggleTarget}
          onClearTarget={() => setSelectedTargetKey(null)}
        />

        {/* Linked Ledger Controls: Segmented Tabs + Search + Quick Add */}
        <div className="border-t border-hairline px-3 py-1 sm:px-5">
          <div className="grid min-w-0 items-center gap-1.5 @min-[46rem]/security-shell:grid-cols-[auto_minmax(0,1fr)_auto]">
            <SegmentedControl
              ariaLabel={t("networkSecurity.tabs.ariaLabel")}
              options={tabOptions}
              value={activeTab}
              onChange={handleSelectTab}
            />

            <div className="flex w-full min-w-0 items-center justify-end gap-2">
              <div className="flex h-8 w-full min-w-0 items-center gap-1.5 rounded-control border border-hairline bg-surface px-2.5 text-muted focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
                <Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={search}
                  aria-label={t("networkSecurity.search.placeholder")}
                  placeholder={t("networkSecurity.search.placeholder")}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-full min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-hint"
                />
                {search ? (
                  <button
                    type="button"
                    aria-label={t("networkSecurity.search.clear")}
                    onClick={() => setSearch("")}
                    className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-badge text-hint hover:bg-surface-subtle hover:text-ink"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                ) : (
                  <kbd
                    aria-hidden="true"
                    className="hidden h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-badge border border-hairline bg-surface-subtle px-1 font-mono text-[0.625rem] leading-none text-hint sm:inline-flex"
                  >
                    /
                  </kbd>
                )}
              </div>
            </div>
            <div className="order-first flex min-w-0 items-center justify-between gap-1 @min-[46rem]/security-shell:order-none">
              <div className="inline-flex min-w-0 items-center gap-1">
                <span className="text-xs font-semibold text-ink @min-[46rem]/security-shell:hidden">
                  {t("networkSecurity.stage.eyebrow")}
                </span>
                <GuideHoverCard
                  topic="staticNatExposure"
                  facts={[
                    { label: t("networkSecurity.stage.natV4Label"), value: stageSummary.exposedNatV4PortCount },
                    { label: t("networkSecurity.stage.natV6Label"), value: stageSummary.exposedNatV6PortCount },
                    { label: t("networkSecurity.columns.blacklist"), value: stageSummary.totalActiveBlockEntries },
                  ]}
                />
              </div>
              <div className="flex items-center gap-0.5">
                <Button type="button" variant="ghost" size="icon-sm" data-action="refresh-security"
                  aria-label={t("networkSecurity.refresh")} disabled={isFetching} onClick={handleRefresh}>
                  <RefreshCw className={cn("size-3.5", isFetching && "motion-safe:animate-spin")} aria-hidden="true" />
                </Button>
                <Button type="button" variant="primary" size="xs" data-action="primary-add-security"
                  onClick={() => setEditor({ kind: activeTab === "all" ? "nat4" : activeTab, original: null })}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t(activeTab === "nat6" ? "networkSecurity.addNatV6" : activeTab === "blacklist" ? "networkSecurity.addBlacklist" : "networkSecurity.addNatV4")}
                </Button>
              </div>
            </div>
          </div>

          {hasActiveFilter ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
              {activeTargetLabel ? (
                <span className="inline-flex items-center gap-1.5 rounded-badge border border-accent/30 bg-accent-soft px-2 py-0.5 font-medium text-accent">
                  <span>
                    {t("networkSecurity.search.filteringTarget", { target: activeTargetLabel })}
                  </span>
                  <button
                    type="button"
                    aria-label={t("networkSecurity.stage.clearTargetFilter")}
                    onClick={() => setSelectedTargetKey(null)}
                    className="cursor-pointer hover:text-ink"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ) : null}
              {allPortsOnly ? (
                <button type="button" onClick={() => setAllPortsOnly(false)} className="inline-flex cursor-pointer items-center gap-1 text-warn hover:underline">
                  <AlertTriangle className="size-3" aria-hidden="true" />
                  {t("networkSecurity.columns.allPorts")}
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
              <span className="text-hint tabular-nums">
                {t("networkSecurity.search.resultCount", { count: filtered.totalMatched })}
              </span>
            </div>
          ) : null}
        </div>

        {/* Visual Cross-Section Rule Ledger */}
        <div className="divide-y divide-hairline border-t border-hairline">
          {hasActiveFilter && filtered.totalMatched === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2.5 rounded-card border border-dashed border-hairline bg-surface px-4 py-10 text-center">
              <p className="text-sm font-semibold text-ink">
                {t("networkSecurity.search.emptyFilteredTitle")}
              </p>
              <p className="max-w-md text-xs text-muted">
                {t("networkSecurity.search.emptyFilteredDesc")}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  setSearch("");
                  setSelectedTargetKey(null);
                  setAllPortsOnly(false);
                }}
              >
                {t("networkSecurity.search.clearFilters")}
              </Button>
            </div>
          ) : (
            <>
              {showNat4Section ? (
                <SecurityLedger
                  kind="nat4"
                  icon={ArrowLeftRight}
                  iconClassName="text-download"
                  count={filtered.nat4.length}
                  title={t("networkSecurity.sections.nat4Title")}
                  description={t("networkSecurity.sections.nat4Desc")}
                  emptyLabel={t(hasActiveFilter
                    ? "networkSecurity.sections.emptyNat4Filtered"
                    : "networkSecurity.sections.emptyNat4")}
                >
                  {filtered.nat4.map((entry, index) => (
                    <NatV4ConduitCard
                      key={entry.config.id ?? index}
                      entry={entry}
                      context={contextIndex}
                      selectedTargetKey={effectiveTargetKey}
                      onSelectTarget={handleToggleTarget}
                      busy={entry.config.id ? busyIds.has(entry.config.id) : false}
                      onToggleEnable={(item) => void handleToggleNatV4(item)}
                      onEdit={(item) => setEditor({ kind: "nat4", original: item.config })}
                      onDelete={(item) => void handleDeleteNatV4(item)}
                    />
                  ))}
                </SecurityLedger>
              ) : null}

              {showNat6Section ? (
                <SecurityLedger
                  kind="nat6"
                  icon={DoorOpen}
                  iconClassName="text-upload"
                  count={filtered.nat6.length}
                  title={t("networkSecurity.sections.nat6Title")}
                  description={t("networkSecurity.sections.nat6Desc")}
                  emptyLabel={t(hasActiveFilter
                    ? "networkSecurity.sections.emptyNat6Filtered"
                    : "networkSecurity.sections.emptyNat6")}
                >
                  {filtered.nat6.map((entry, index) => (
                    <NatV6ConduitCard
                      key={entry.config.id ?? index}
                      entry={entry}
                      context={contextIndex}
                      selectedTargetKey={effectiveTargetKey}
                      onSelectTarget={handleToggleTarget}
                      busy={entry.config.id ? busyIds.has(entry.config.id) : false}
                      onToggleEnable={(item) => void handleToggleNatV6(item)}
                      onEdit={(item) => setEditor({ kind: "nat6", original: item.config })}
                      onDelete={(item) => void handleDeleteNatV6(item)}
                    />
                  ))}
                </SecurityLedger>
              ) : null}

              {showBlacklistSection ? (
                <SecurityLedger
                  kind="blacklist"
                  icon={ShieldBan}
                  iconClassName="text-dns-block"
                  count={filtered.blacklists.length}
                  title={t("networkSecurity.sections.blacklistTitle")}
                  description={t("networkSecurity.sections.blacklistDesc")}
                  emptyLabel={t(hasActiveFilter
                    ? "networkSecurity.sections.emptyBlacklistFiltered"
                    : "networkSecurity.sections.emptyBlacklist")}
                >
                  {filtered.blacklists.map((entry, index) => (
                    <BlacklistShieldCard
                      key={entry.config.id ?? index}
                      entry={entry}
                      busy={entry.config.id ? busyIds.has(entry.config.id) : false}
                      onToggleEnable={(item) => void handleToggleBlacklist(item)}
                      onEdit={(item) => setEditor({ kind: "blacklist", original: item.config })}
                      onDelete={(item) => void handleDeleteBlacklist(item)}
                    />
                  ))}
                </SecurityLedger>
              ) : null}
            </>
          )}
        </div>
      </section>

      {/* Centered Wide Modals (Bottom Sheet on 390px) */}
      <NatV4EditorModal
        open={editor.kind === "nat4"}
        original={editor.kind === "nat4" ? editor.original : null}
        wanLinks={wanLinks}
        devices={enrolledDevices}
        onOpenChange={closeEditor}
        onReload={handleReload}
      />

      <NatV6EditorModal
        open={editor.kind === "nat6"}
        original={editor.kind === "nat6" ? editor.original : null}
        wanLinks={wanLinks}
        devices={enrolledDevices}
        onOpenChange={closeEditor}
        onReload={handleReload}
      />

      <BlacklistEditorModal
        open={editor.kind === "blacklist"}
        original={editor.kind === "blacklist" ? editor.original : null}
        onOpenChange={closeEditor}
        onReload={handleReload}
      />
    </div>
  );
}
