import { useCallback, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  DoorOpen,
  Plus,
  Search,
  ShieldBan,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PageStateCard } from "@/components/ui/page-state";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import { BlacklistEditorModal } from "./BlacklistEditorModal";
import {
  BlacklistShieldCard,
  NatV4ConduitCard,
  NatV6ConduitCard,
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

  const [activeTab, setActiveTab] = useState<SecurityTabId>("all");
  const [search, setSearch] = useState("");
  const [selectedTargetKey, setSelectedTargetKey] = useState<string | null>(null);
  const [editor, setEditor] = useState<ActiveEditor>({ kind: "closed" });
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());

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
          })
        : null,
    [bundle, contextIndex, activeTab, search, effectiveTargetKey],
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
    setSelectedTargetKey((prev) => (prev === targetKey ? null : targetKey));
    setActiveTab((prev) => (prev === "blacklist" ? "all" : prev));
  }, []);

  const handleSelectTab = useCallback((tab: SecurityTabId) => {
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
          setEditor({ kind: "nat4", original: entry.config });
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
    [markBusy, notify, t],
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
          setEditor({ kind: "nat6", original: entry.config });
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
    [markBusy, notify, t],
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

  const hasActiveFilter = search.trim().length > 0 || effectiveTargetKey !== null;
  const showNat4Section = activeTab === "all" || activeTab === "nat4";
  const showNat6Section = activeTab === "all" || activeTab === "nat6";
  const showBlacklistSection =
    (activeTab === "all" && !effectiveTargetKey) || activeTab === "blacklist";

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4 pb-6 sm:px-6 lg:px-7">
      <section
        data-slot="security-workbench"
        aria-busy={isFetching}
        className="overflow-hidden rounded-card border border-hairline bg-surface shadow-card"
      >
        {/* Top Exposure Posture Visual Stage */}
        <SecurityStage
          summary={stageSummary}
          activeTab={activeTab}
          selectedTargetKey={effectiveTargetKey}
          isFetching={isFetching}
          onSelectTab={handleSelectTab}
          onToggleTarget={handleToggleTarget}
          onClearTarget={() => setSelectedTargetKey(null)}
          onRefresh={handleRefresh}
          onCreateNatV4={() => setEditor({ kind: "nat4", original: null })}
          onCreateNatV6={() => setEditor({ kind: "nat6", original: null })}
          onCreateBlacklist={() => setEditor({ kind: "blacklist", original: null })}
        />

        {/* Linked Ledger Controls: Segmented Tabs + Search + Quick Add */}
        <div className="border-t border-hairline px-4 py-3 sm:px-5 lg:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <SegmentedControl
              ariaLabel={t("networkSecurity.tabs.ariaLabel")}
              options={tabOptions}
              value={activeTab}
              onChange={handleSelectTab}
            />

            <div className="flex w-full min-w-0 items-center justify-end gap-2 sm:w-auto">
              <div className="flex h-8 w-full min-w-0 items-center gap-1.5 rounded-control border border-hairline bg-surface px-2.5 text-muted focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15 sm:w-72 lg:w-80">
                <Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
                <input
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
                ) : null}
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
              <span className="text-hint tabular-nums">
                {t("networkSecurity.search.resultCount", { count: filtered.totalMatched })}
              </span>
            </div>
          ) : null}
        </div>

        {/* Visual Cross-Section Rule Ledger */}
        <div className="space-y-6 border-t border-hairline bg-surface-subtle/20 p-4 sm:p-5 lg:p-6">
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
                }}
              >
                {t("networkSecurity.search.clearFilters")}
              </Button>
            </div>
          ) : (
            <>
              {/* IPv4 Static Port Forwards */}
              {showNat4Section ? (
                <div data-slot="security-section-nat4" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <ArrowLeftRight className="size-4 shrink-0 text-download" strokeWidth={1.7} aria-hidden="true" />
                        <h2 className="text-sm font-semibold text-ink">
                          {t("networkSecurity.sections.nat4Title")}
                        </h2>
                        <span className="font-mono text-xs text-hint tabular-nums">
                          {filtered.nat4.length}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
                        {t("networkSecurity.sections.nat4Desc")}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      data-action="add-nat4"
                      onClick={() => setEditor({ kind: "nat4", original: null })}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{t("networkSecurity.addNatV4")}</span>
                    </Button>
                  </div>

                  {filtered.nat4.length === 0 ? (
                    <div className="rounded-card border border-dashed border-hairline bg-surface/65 px-4 py-6 text-center text-xs text-muted">
                      {t(
                        hasActiveFilter
                          ? "networkSecurity.sections.emptyNat4Filtered"
                          : "networkSecurity.sections.emptyNat4",
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filtered.nat4.map((entry, idx) => {
                        const rowKey = entry.config.id ?? `nat4-${idx}`;
                        return (
                          <NatV4ConduitCard
                            key={rowKey}
                            entry={entry}
                            context={contextIndex}
                            selectedTargetKey={effectiveTargetKey}
                            busy={entry.config.id ? busyIds.has(entry.config.id) : false}
                            onToggleEnable={(item) => void handleToggleNatV4(item)}
                            onEdit={(item) => setEditor({ kind: "nat4", original: item.config })}
                            onDelete={(item) => void handleDeleteNatV4(item)}
                            onSelectTarget={handleToggleTarget}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              {/* IPv6 Inbound Allow (Strictly Separate Grammar) */}
              {showNat6Section ? (
                <div data-slot="security-section-nat6" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <DoorOpen className="size-4 shrink-0 text-upload" strokeWidth={1.7} aria-hidden="true" />
                        <h2 className="text-sm font-semibold text-ink">
                          {t("networkSecurity.sections.nat6Title")}
                        </h2>
                        <span className="font-mono text-xs text-hint tabular-nums">
                          {filtered.nat6.length}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
                        {t("networkSecurity.sections.nat6Desc")}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      data-action="add-nat6"
                      onClick={() => setEditor({ kind: "nat6", original: null })}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{t("networkSecurity.addNatV6")}</span>
                    </Button>
                  </div>

                  {filtered.nat6.length === 0 ? (
                    <div className="rounded-card border border-dashed border-hairline bg-surface/65 px-4 py-6 text-center text-xs text-muted">
                      {t(
                        hasActiveFilter
                          ? "networkSecurity.sections.emptyNat6Filtered"
                          : "networkSecurity.sections.emptyNat6",
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filtered.nat6.map((entry, idx) => {
                        const rowKey = entry.config.id ?? `nat6-${idx}`;
                        return (
                          <NatV6ConduitCard
                            key={rowKey}
                            entry={entry}
                            context={contextIndex}
                            selectedTargetKey={effectiveTargetKey}
                            busy={entry.config.id ? busyIds.has(entry.config.id) : false}
                            onToggleEnable={(item) => void handleToggleNatV6(item)}
                            onEdit={(item) => setEditor({ kind: "nat6", original: item.config })}
                            onDelete={(item) => void handleDeleteNatV6(item)}
                            onSelectTarget={handleToggleTarget}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              {/* Firewall Blacklists (Shield Wall) */}
              {showBlacklistSection ? (
                <div data-slot="security-section-blacklist" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <ShieldBan className="size-4 shrink-0 text-dns-block" strokeWidth={1.7} aria-hidden="true" />
                        <h2 className="text-sm font-semibold text-ink">
                          {t("networkSecurity.sections.blacklistTitle")}
                        </h2>
                        <span className="font-mono text-xs text-hint tabular-nums">
                          {filtered.blacklists.length}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
                        {t("networkSecurity.sections.blacklistDesc")}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      data-action="add-blacklist"
                      onClick={() => setEditor({ kind: "blacklist", original: null })}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{t("networkSecurity.addBlacklist")}</span>
                    </Button>
                  </div>

                  {filtered.blacklists.length === 0 ? (
                    <div className="rounded-card border border-dashed border-hairline bg-surface/65 px-4 py-6 text-center text-xs text-muted">
                      {t(
                        hasActiveFilter
                          ? "networkSecurity.sections.emptyBlacklistFiltered"
                          : "networkSecurity.sections.emptyBlacklist",
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
                      {filtered.blacklists.map((entry, idx) => {
                        const rowKey = entry.config.id ?? `bl-${idx}`;
                        return (
                          <BlacklistShieldCard
                            key={rowKey}
                            entry={entry}
                            busy={entry.config.id ? busyIds.has(entry.config.id) : false}
                            onToggleEnable={(item) => void handleToggleBlacklist(item)}
                            onEdit={(item) => setEditor({ kind: "blacklist", original: item.config })}
                            onDelete={(item) => void handleDeleteBlacklist(item)}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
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
        onOpenChange={(open) => {
          if (!open) setEditor({ kind: "closed" });
        }}
        onReload={handleReload}
      />

      <NatV6EditorModal
        open={editor.kind === "nat6"}
        original={editor.kind === "nat6" ? editor.original : null}
        wanLinks={wanLinks}
        devices={enrolledDevices}
        onOpenChange={(open) => {
          if (!open) setEditor({ kind: "closed" });
        }}
        onReload={handleReload}
      />

      <BlacklistEditorModal
        open={editor.kind === "blacklist"}
        original={editor.kind === "blacklist" ? editor.original : null}
        onOpenChange={(open) => {
          if (!open) setEditor({ kind: "closed" });
        }}
        onReload={handleReload}
      />
    </div>
  );
}
