import { ledgerText } from "@/components/ui/table";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronRight,
  DoorOpen,
  Plus,
  Search,
  ShieldBan,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Input } from "@/components/ui/input";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker, type ScopePickerOption } from "@/components/ui/scope-picker";
import { RefreshButton } from "@/components/ui/refresh-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useToast } from "@/components/ui/toast";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { hasInvertedGeoSource } from "@/lib/domain/security";
import { cn } from "@/lib/utils";
import { SecurityFilters } from "./SecurityFilters";
import { BlacklistEditorModal } from "./BlacklistEditorModal";
import {
  BlacklistShieldCard,
  NatV4ConduitCard,
  NatV6ConduitCard,
  SecurityLedgerColumns,
  SECURITY_GRID,
} from "./ExposureConduitCards";
import { NatV4EditorModal } from "./NatV4EditorModal";
import { NatV6EditorModal } from "./NatV6EditorModal";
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
  facetSecurityRules,
  groupSecurityRules,
  securityRules,
  type SecurityProtocolFilter,
  type SecurityStatusFilter,
  type SecurityPortFilter,
  type SecurityRule,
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
  const [params] = useSearchParams();
  const guide = params.get("guide");
  const linkedGuide = guide === "staticNatExposure" || guide === "ipv6InboundAllow" || guide === "ipv6AllPorts" || guide === "firewallBlacklist" ? guide : null;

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
  const [protocol, setProtocol] = useState<SecurityProtocolFilter>("all");
  const [status, setStatus] = useState<SecurityStatusFilter>("all");
  const [port, setPort] = useState<SecurityPortFilter>("all");
  const [view, setView] = useState<"list" | "grouped">("list");
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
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

  const matchingRules = useMemo(() => bundle ? securityRules(filterSecurityBundle(bundle, contextIndex, {
    tab: activeTab, search, targetKey: effectiveTargetKey,
  }), contextIndex) : [], [bundle, contextIndex, activeTab, search, effectiveTargetKey]);
  const facets = useMemo(() => facetSecurityRules(matchingRules, { protocol, status, port }), [matchingRules, protocol, status, port]);
  const groups = useMemo(() => view === "grouped" ? groupSecurityRules(facets.rows, effectiveTargetKey) : [],
    [facets.rows, view, effectiveTargetKey]);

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
    if (tab === "blacklist") {
      setSelectedTargetKey(null);
      setProtocol("all");
      setPort("all");
    }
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
      if (nextEnable && hasInvertedGeoSource(entry.config.source)) {
        notify(t("networkSecurity.toast.clearGeoInverse"), "error");
        setEditor({ kind: "blacklist", original: entry.config });
        return;
      }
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
    [markBusy, notify, setEditor, t],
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

  const hasActiveFilter = Boolean(search.trim() || effectiveTargetKey || protocol !== "all" || status !== "all" || port !== "all");
  const counts = {
    all: (stageSummary?.totalNatV4Rules ?? 0) + (stageSummary?.totalNatV6Rules ?? 0) + (stageSummary?.totalBlacklistRules ?? 0),
    nat4: stageSummary?.totalNatV4Rules ?? 0,
    nat6: stageSummary?.totalNatV6Rules ?? 0,
    blacklist: stageSummary?.totalBlacklistRules ?? 0,
  };
  const targets = stageSummary?.exposedTargets ?? [];
  const targetOptions: ScopePickerOption[] = targets.map((target) => ({
    value: target.key,
    label: target.kind === "local" ? t("networkSecurity.common.routerLocal")
      : target.label ?? target.address ?? t("networkSecurity.common.unknownDevice", { id: target.deviceId?.slice(0, 8) }),
    count: target.totalRuleCount,
    code: target.label ? target.address ?? undefined : undefined,
    statusTone: target.hasActiveV6AllPorts ? "degraded" : undefined,
    searchText: [target.address, target.deviceId].filter(Boolean).join(" "),
  }));

  function resetFilters() {
    setSearch("");
    setSelectedTargetKey(null);
    setProtocol("all");
    setStatus("all");
    setPort("all");
  }

  function toggleGroup(key: string) {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function createRule(kind: Exclude<SecurityTabId, "all">) {
    setEditor({ kind, original: null });
  }

  const createOptions = [
    { kind: "nat4", icon: ArrowLeftRight, label: t("networkSecurity.stage.natV4Label") },
    { kind: "nat6", icon: DoorOpen, label: t("networkSecurity.stage.natV6Label") },
    { kind: "blacklist", icon: ShieldBan, label: t("networkSecurity.stage.blacklistLabel") },
  ] as const;
  const createLabel = t("networkSecurity.addRule");
  const searchLabel = t("networkSecurity.search.label");

  function renderRule(rule: SecurityRule, index: number, groupTargetKey?: string) {
    const key = `${rule.kind}:${rule.entry.config.id ?? index}`;
    const busy = busyIds.has(rule.entry.config.id ?? "");
    const targetActions = {
      context: contextIndex,
      selectedTargetKey: effectiveTargetKey,
      groupTargetKey,
      onSelectTarget: handleToggleTarget,
    };
    switch (rule.kind) {
      case "nat4":
        return <NatV4ConduitCard key={key} entry={rule.entry} busy={busy} {...targetActions}
          onToggleEnable={handleToggleNatV4} onDelete={handleDeleteNatV4}
          onEdit={(item) => setEditor({ kind: "nat4", original: item.config })} />;
      case "nat6":
        return <NatV6ConduitCard key={key} entry={rule.entry} busy={busy} {...targetActions}
          onToggleEnable={handleToggleNatV6} onDelete={handleDeleteNatV6}
          onEdit={(item) => setEditor({ kind: "nat6", original: item.config })} />;
      case "blacklist":
        return <BlacklistShieldCard key={key} entry={rule.entry} busy={busy} mixedView={activeTab === "all"}
          onToggleEnable={handleToggleBlacklist} onDelete={handleDeleteBlacklist}
          onEdit={(item) => setEditor({ kind: "blacklist", original: item.config })} />;
    }
  }

  return (
    <WorkspaceFrame bar={<>
      <WorkbenchBar inline
        views={
          <WorkbenchViewTabs label={t("networkSecurity.tabs.ariaLabel")} value={activeTab} onChange={handleSelectTab}
            items={SECURITY_TABS.map((value) => ({
              value, label: bundle ? `${t(`networkSecurity.tabs.${value}`)} (${counts[value]})` : t(`networkSecurity.tabs.${value}`),
            }))} />
        }
        search={<Input size="sm" ref={searchInputRef} type="search" aria-label={searchLabel} placeholder={t("networkSecurity.search.placeholder")}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} value={search} onChange={(event) => setSearch(event.target.value)}
          leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />}
          trailing={<kbd aria-hidden="true" className="hidden font-mono text-xs sm:inline">{"/"}</kbd>} />}
        scope={activeTab !== "blacklist" && <ScopePicker searchable
          label={t("networkSecurity.stage.targetsTitle")} value={effectiveTargetKey ?? "all"}
          options={targetOptions} all={{ value: "all", label: t("networkSecurity.stage.clearTargetFilter") }}
          onChange={(value) => setSelectedTargetKey(value === "all" ? null : value)} />}
        actions={<>
          <SegmentedControl ariaLabel={t("networkSecurity.layout.label")} value={view} onChange={setView} options={[
            { value: "list", label: t("networkSecurity.layout.list") },
            { value: "grouped", label: t("networkSecurity.layout.grouped") },
          ]} />
          <RefreshButton label={t("networkSecurity.refresh")} disabled={isFetching} onRefresh={refetch} />
          <RowActionMenu label={createLabel} caption={createLabel} icon={Plus} primary
            action="primary-add-security" disabled={!bundle}
            items={createOptions.map(({ kind, icon, label }) => ({ id: kind, icon, label, onSelect: () => createRule(kind) }))} />
        </>}
      />
      {linkedGuide && <div className="flex items-center gap-1 border-b border-hairline px-4 py-2 text-xs text-muted sm:px-5">
        <GuideHoverCard topic={linkedGuide} facts={[]}>
          {t(`guide.${linkedGuide}.title`)}
        </GuideHoverCard>
      </div>}
      {bundle && <SecurityFilters facets={facets} protocol={protocol} status={status} port={port}
        onProtocol={setProtocol} onStatus={setStatus} onPort={setPort} onClear={hasActiveFilter ? resetFilters : undefined} />}
    </>}>
      <div data-slot="security-workbench" className="@container/security min-w-0" aria-busy={isFetching}>
        <h1 className="sr-only">{t("networkSecurity.title")}</h1>
        {isError && bundle && <div className="flex flex-wrap items-center gap-2 border-b border-hairline bg-warn-soft px-4 py-2 text-xs text-warn sm:px-5">
          <p role="status">{t("networkSecurity.refreshStale")}</p>
          <Button type="button" size="xs" disabled={isFetching} onClick={handleRefresh}>{t("common.retry")}</Button>
        </div>}
        <LedgerFrame label={t("networkSecurity.title")} header={<SecurityLedgerColumns tab={activeTab} counts={bundle ? counts : undefined} />}
          headerClassName={`${SECURITY_GRID} hidden @min-[42rem]/security:grid`}
          state={isLoading && !bundle ? { kind: "loading", message: t("networkSecurity.loading") }
            : isError && !bundle ? { kind: "error", message: t("networkSecurity.errorTitle"),
                action: <Button type="button" size="xs" onClick={handleRefresh}>{t("common.retry")}</Button> }
            : !facets.rows.length ? {
                kind: hasActiveFilter ? "filteredEmpty" : "unconfigured",
                message: t(hasActiveFilter ? "networkSecurity.search.emptyFilteredTitle" : activeTab === "all"
                  ? "networkSecurity.sections.emptyAll" : activeTab === "nat4" ? "networkSecurity.sections.emptyNat4"
                  : activeTab === "nat6" ? "networkSecurity.sections.emptyNat6" : "networkSecurity.sections.emptyBlacklist"),
                action: hasActiveFilter ? (
                  <Button type="button" size="xs" onClick={resetFilters}>{t("networkSecurity.search.clearFilters")}</Button>
                ) : undefined,
              } : undefined}>
          {view === "list" ? facets.rows.map((rule, index) => renderRule(rule, index)) : groups.map(({ key, target, rows }) => {
            const expanded = !collapsedGroups.has(key);
            const name = !target ? t("networkSecurity.stage.blacklistLabel") : target.kind === "local" ? t("networkSecurity.common.routerLocal")
              : target.kind === "unbound" ? t("networkSecurity.common.unboundTarget")
              : target.label ?? target.address ?? t("networkSecurity.common.unknownDevice", { id: target.unresolvedDeviceId?.slice(0, 8) });
            return (
              <section key={key} data-slot="security-device-group">
                <button type="button" aria-expanded={expanded} onClick={() => toggleGroup(key)}
                  className="flex h-9 w-full min-w-0 cursor-pointer items-center gap-2 border-b border-hairline bg-surface-subtle/50 px-4 sm:px-5 text-left outline-accent hover:bg-surface-subtle focus-visible:-outline-offset-2 focus-visible:outline-2">
                  <ChevronRight className={cn("size-3.5 shrink-0 text-hint transition-transform", expanded && "rotate-90")} aria-hidden="true" />
                  <span className={cn("truncate", ledgerText.name)}>{name}</span>
                  {target?.address && target.address !== name && <span className={cn("hidden truncate sm:block", ledgerText.secondaryReading)}>{target.address}</span>}
                  <span className={cn("ml-auto shrink-0", ledgerText.detail)}>{t("networkSecurity.layout.ruleCount", { count: rows.length })}</span>
                </button>
                {expanded && rows.map((rule, index) => renderRule(rule, index, key))}
              </section>
            );
          })}
        </LedgerFrame>
      </div>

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
    </WorkspaceFrame>
  );
}
