import { useCallback, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  DoorOpen,
  Plus,
  RefreshCw,
  Search,
  ShieldBan,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import type { VistaSectionMeta } from "@/router/routes";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { ModalDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker, type ScopePickerOption } from "@/components/ui/scope-picker";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useToast } from "@/components/ui/toast";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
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

export function SecurityWorkbench({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const desktop = useMediaQuery("(min-width: 768px)");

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
  const [createPickerOpen, setCreatePickerOpen] = useState(false);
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

  const hasActiveFilter = Boolean(search.trim() || effectiveTargetKey || allPortsOnly);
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
    count: `v4 ${target.activeV4Count} · v6 ${target.activeV6Count}`,
    statusTone: target.hasV6AllPorts ? "degraded" : undefined,
    badge: target.hasV6AllPorts ? t(target.hasActiveV6AllPorts
      ? "networkSecurity.stage.targetAllPortsTip" : "networkSecurity.stage.targetPausedAllPortsTip") : undefined,
    searchText: target.address ?? target.deviceId ?? undefined,
  }));
  const allPortsCount = stageSummary?.activeV6AllPortsCount ?? 0;
  if (allPortsCount || allPortsOnly) {
    targetOptions.unshift({
      value: "all-ports",
      label: t("networkSecurity.stage.natV6AllAlert", { count: allPortsCount }),
      statusTone: "degraded",
    });
  }

  function selectScope(value: string) {
    setAllPortsOnly(value === "all-ports");
    setSelectedTargetKey(value === "all" || value === "all-ports" ? null : value);
    if (value === "all-ports") setActiveTab("nat6");
  }

  function createRule(kind: Exclude<SecurityTabId, "all">) {
    setCreatePickerOpen(false);
    setEditor({ kind, original: null });
  }

  const createOptions = [
    { kind: "nat4", icon: ArrowLeftRight, label: t("networkSecurity.stage.natV4Label") },
    { kind: "nat6", icon: DoorOpen, label: t("networkSecurity.stage.natV6Label") },
    { kind: "blacklist", icon: ShieldBan, label: t("networkSecurity.stage.blacklistLabel") },
  ] as const;
  const createLabel = t(activeTab === "all" ? "networkSecurity.addRule" : activeTab === "nat4" ? "networkSecurity.addNatV4"
    : activeTab === "nat6" ? "networkSecurity.addNatV6" : "networkSecurity.addBlacklist");
  const searchLabel = t("networkSecurity.search.placeholder");

  return (
    <WorkspaceFrame section={section} bar={
      <WorkbenchBar
        views={<WorkbenchViewTabs label={t("networkSecurity.tabs.ariaLabel")} value={activeTab} onChange={handleSelectTab}
          items={SECURITY_TABS.map((value) => ({
            value, label: desktop && bundle ? `${t(`networkSecurity.tabs.${value}`)} (${counts[value]})` : t(`networkSecurity.tabs.${value}`),
          }))} />}
        scope={<ScopePicker label={t("networkSecurity.stage.targetsTitle")} value={allPortsOnly ? "all-ports" : effectiveTargetKey ?? "all"}
          options={targetOptions} all={{ value: "all", label: t("networkSecurity.stage.clearTargetFilter") }}
          disabled={activeTab === "blacklist"} onChange={selectScope} />}
        search={<Input ref={searchInputRef} type="search" aria-label={searchLabel} placeholder={searchLabel}
          value={search} onChange={(event) => setSearch(event.target.value)}
          leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />}
          trailing={<kbd aria-hidden="true" className="hidden font-mono text-xs sm:inline">{"/"}</kbd>} />}
        meta={
          <span className="hidden lg:inline-flex">
            <GuideHoverCard topic="staticNatExposure" facts={stageSummary ? [
              { label: t("networkSecurity.stage.natV4Label"), value: `${stageSummary.activeNatV4Rules}/${counts.nat4}` },
              { label: t("networkSecurity.stage.natV6Label"), value: `${stageSummary.activeNatV6Rules}/${counts.nat6}` },
              { label: t("networkSecurity.stage.blacklistLabel"), value: `${stageSummary.activeBlacklistRules}/${counts.blacklist}` },
            ] : []} />
          </span>
        }
        actions={
          <>
            <Tooltip content={t("networkSecurity.refresh")}>
              <Button type="button" variant="ghost" size="icon-sm" disabled={isFetching}
                aria-label={t("networkSecurity.refresh")} onClick={handleRefresh}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
              </Button>
            </Tooltip>
            <Tooltip content={createLabel}>
              <Button type="button" variant="primary" size={desktop ? "sm" : "icon"} aria-label={createLabel}
                data-action="primary-add-security" disabled={!bundle}
                aria-haspopup={activeTab === "all" ? "dialog" : undefined}
                aria-expanded={activeTab === "all" ? createPickerOpen : undefined}
                onClick={() => activeTab === "all" ? setCreatePickerOpen(true) : createRule(activeTab)}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span className="hidden xl:inline">{createLabel}</span>
              </Button>
            </Tooltip>
          </>
        }
      />
    }>
      <div data-slot="security-workbench" className="@container/security min-w-0" aria-busy={isFetching}>
        <LedgerFrame label={t("networkSecurity.title")} header={<SecurityLedgerColumns blacklist={activeTab === "blacklist"} />}
          headerClassName={`${SECURITY_GRID} hidden @min-[42rem]/security:grid`}
          state={isLoading && !bundle ? { kind: "loading", message: t("networkSecurity.loading") }
            : isError && !bundle ? { kind: "error", message: t("networkSecurity.errorTitle"),
                action: <Button type="button" size="xs" onClick={handleRefresh}>{t("common.retry")}</Button> }
            : !filtered?.totalMatched ? {
                kind: hasActiveFilter ? "filteredEmpty" : "unconfigured",
                message: t(hasActiveFilter ? "networkSecurity.search.emptyFilteredTitle" : activeTab === "all"
                  ? "networkSecurity.sections.emptyAll" : activeTab === "nat4" ? "networkSecurity.sections.emptyNat4"
                  : activeTab === "nat6" ? "networkSecurity.sections.emptyNat6" : "networkSecurity.sections.emptyBlacklist"),
                action: hasActiveFilter ? (
                  <Button type="button" size="xs" onClick={() => { setSearch(""); selectScope("all"); }}>
                    {t("networkSecurity.search.clearFilters")}
                  </Button>
                ) : undefined,
              } : undefined}>
          {filtered?.nat4.map((entry, index) => (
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
          {filtered?.nat6.map((entry, index) => (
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
          {filtered?.blacklists.map((entry, index) => (
            <BlacklistShieldCard
              key={entry.config.id ?? index}
              entry={entry}
              mixedView={activeTab === "all"}
              busy={entry.config.id ? busyIds.has(entry.config.id) : false}
              onToggleEnable={(item) => void handleToggleBlacklist(item)}
              onEdit={(item) => setEditor({ kind: "blacklist", original: item.config })}
              onDelete={(item) => void handleDeleteBlacklist(item)}
            />
          ))}
        </LedgerFrame>
      </div>

      <ModalDialog open={createPickerOpen} onOpenChange={setCreatePickerOpen} size="compact"
        title={t("networkSecurity.addRule")} closeLabel={t("forms.cancel")}>
        <div className="grid gap-2 pt-2">
          {createOptions.map(({ kind, icon: Icon, label }) => (
            <Button key={kind} type="button" size="lg" onClick={() => createRule(kind)}>
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
      </ModalDialog>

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
