import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Download, Plus, Search } from "lucide-react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Input } from "@/components/ui/input";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker } from "@/components/ui/scope-picker";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useToast } from "@/components/ui/toast";
import { useGlobalTerminal } from "@/features/terminal/GlobalTerminalProvider";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import {
  deleteNativeContainer,
  deleteNativeNetwork,
  fetchNativeNetwork,
  pullDockerReference,
  pullNativeImage,
  removeDockerContainer,
  removeDockerImage,
  removeNativeImage,
  restartNativeContainer,
  saveNativeNetwork,
  startDockerContainer,
  startDockerService,
  startNativeContainer,
  stopDockerContainer,
  stopDockerService,
  stopNativeContainer,
} from "@/lib/api/containers";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { ContainerWorkbenchActions, runtimeCount } from "./ContainerWorkbenchActions";
import { DockerBerthsPanel } from "./DockerBerthsPanel";
import { DockerRunModal } from "./DockerRunModal";
import { ImagesNetworksPanel, type AssetScope } from "./ImagesNetworksPanel";
import { NativeBerthsPanel } from "./NativeBerthsPanel";
import { NativeContainerModal } from "./NativeContainerModal";
import { NativeLogsModal } from "./NativeLogsModal";
import { NativeNetworkModal } from "./NativeNetworkModal";
import {
  clampContainersTab,
  filterDockerContainers,
  filterNativeContainers,
  indexDockerExits,
  mergePullTasks,
  resolveAvailableTabs,
  summarizeShipyardStage,
  type ContainersTab,
  type DockerStatusFilter,
  type NativeStatusFilter,
} from "./containers-workbench-model";
import {
  formatContainerApiError,
  useContainersBundleQuery,
  useLivePullTaskStreams,
} from "./useContainersWorkbench";


export function ContainersWorkbench() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const system = useRouterSystem();

  // Strictly capability-gated: routers without native container support never probe /api/v1/container/*.
  const hasNative = Boolean(system.capabilities?.includes("container"));

  const [params] = useSearchParams();
  const guide = params.get("guide");
  const [tab, setTab] = useState<ContainersTab>(guide === "dockerRegistryPorts" ? "images" : "docker");
  const activeTab = clampContainersTab(tab, hasNative);

  // Filters
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [dockerFilter, setDockerFilter] = useState<DockerStatusFilter>("all");
  const [nativeFilter, setNativeFilter] = useState<NativeStatusFilter>("all");

  const [assetScope, setAssetScope] = useState<AssetScope>("all");
  const [pullOpen, setPullOpen] = useState(guide === "dockerRegistryPorts");
  useEffect(() => {
    if (guide === "dockerRegistryPorts") {
      setTab("images");
      setPullOpen(true);
    } else if (guide === "containerNetnsExits") {
      setTab("docker");
    }
  }, [guide]);

  // Operational state
  const [dockerServiceBusy, setDockerServiceBusy] = useState(false);
  const [busyDockerNames, setBusyDockerNames] = useState<Record<string, boolean>>({});
  const [busyNativeIds, setBusyNativeIds] = useState<Record<string, boolean>>({});
  const [busyAssets, setBusyAssets] = useState<Record<string, boolean>>({});
  const [pullSubmitting, setPullSubmitting] = useState(false);

  // Modals & explicit opt-in Router Terminal Dock (NEVER auto-connects on load!)
  const [dockerRunOpen, setDockerRunOpen] = useState(false);
  const [runImage, setRunImage] = useState("");
  const [nativeEditor, setNativeEditor] = useState<{ open: boolean; id: string | null }>({
    open: false,
    id: null,
  });
  const [nativeLogs, setNativeLogs] = useState<{
    open: boolean;
    target: { id: string; name: string } | null;
  }>({ open: false, target: null });
  const [nativeNetModal, setNativeNetModal] = useState<{ open: boolean; id: string | null }>({
    open: false,
    id: null,
  });
  const openTerminalGuide = guide === "routerHostPty";
  const { show: showTerminal } = useGlobalTerminal();
  useEffect(() => {
    if (openTerminalGuide) showTerminal();
  }, [openTerminalGuide, showTerminal]);

  const anyEditorOpen = dockerRunOpen || nativeEditor.open || nativeNetModal.open;

  const query = useContainersBundleQuery({
    includeNative: hasNative,
    enabled: system.capabilities !== undefined,
    paused: anyEditorOpen,
  });
  const bundle = query.data;

  const dockerRunning = bundle?.docker.state === "running";
  const streams = useLivePullTaskStreams({ dockerRunning, hasNative });

  const mergedTasks = useMemo(
    () =>
      mergePullTasks({
        dockerTasks: bundle?.docker.tasks,
        nativeTasks: bundle?.native?.tasks,
        liveDockerTasks: streams.liveDockerTasks,
        liveNativeTasks: streams.liveNativeTasks,
        includeNative: hasNative,
      }),
    [bundle?.docker.tasks, bundle?.native?.tasks, streams.liveDockerTasks, streams.liveNativeTasks, hasNative],
  );

  const stageSummary = useMemo(
    () => summarizeShipyardStage(bundle, mergedTasks, hasNative),
    [bundle, mergedTasks, hasNative],
  );

  const dockerExitMap = useMemo(
    () => indexDockerExits(bundle?.exits ?? []),
    [bundle?.exits],
  );

  const networkMap = useMemo(
    () => new Map(bundle?.native?.networks?.flatMap((network) => network.id ? [[network.id, network] as const] : [])),
    [bundle?.native?.networks],
  );
  const dockerRows = filterDockerContainers(bundle?.docker.containers ?? null, dockerExitMap, { query: search, statusFilter: dockerFilter });
  const nativeRows = filterNativeContainers(bundle?.native?.containers, networkMap, { query: search, statusFilter: nativeFilter });
  const searchingRuntimes = activeTab === "docker" || activeTab === "native";
  useSearchShortcut(searchInput);

  const sibling = activeTab === "docker" ? "native" : "docker";
  const extraHits = hasNative && search.trim() && searchingRuntimes
    ? (sibling === "docker"
      ? filterDockerContainers(bundle?.docker.containers ?? null, dockerExitMap, { query: search, statusFilter: "all" })
      : filterNativeContainers(bundle?.native?.containers, networkMap, { query: search, statusFilter: "all" })).length
    : 0;

  const tabs = resolveAvailableTabs(hasNative);
  function tabLabel(value: ContainersTab) {
    const count = value === "docker" ? runtimeCount(stageSummary.dockerRunning, stageSummary.dockerTotal)
      : value === "native" ? runtimeCount(stageSummary.nativeRunning, stageSummary.nativeTotal) : null;
    return count === null ? t(`containers.tabs.${value}`) : `${t(`containers.tabs.${value}`)} (${count})`;
  }

  function openDockerRun(image = "") {
    setRunImage(image);
    setDockerRunOpen(true);
  }

  function selectSibling() {
    if (sibling === "docker") setDockerFilter("all");
    else setNativeFilter("all");
    setTab(sibling);
    searchInput.current?.focus();
  }

  const setDockerBusy = useCallback((name: string, busy: boolean) => {
    setBusyDockerNames((prev) => ({ ...prev, [name]: busy }));
  }, []);

  const setNativeBusy = useCallback((id: string, busy: boolean) => {
    setBusyNativeIds((prev) => ({ ...prev, [id]: busy }));
  }, []);

  const setAssetBusy = useCallback((key: string, busy: boolean) => {
    setBusyAssets((prev) => ({ ...prev, [key]: busy }));
  }, []);

  const handleStartDockerService = useCallback(async () => {
    if (dockerServiceBusy) return;
    setDockerServiceBusy(true);
    const res = await startDockerService();
    setDockerServiceBusy(false);
    if (res.kind === "success") {
      notify(t("containers.toast.dockerServiceStarted"), "success");
    } else {
      notify(formatContainerApiError(t, res.error), "error");
    }
  }, [dockerServiceBusy, notify, t]);

  const handleStopDockerService = useCallback(async () => {
    if (dockerServiceBusy) return;
    setDockerServiceBusy(true);
    const res = await stopDockerService();
    setDockerServiceBusy(false);
    if (res.kind === "success") {
      notify(t("containers.toast.dockerServiceStopped"), "info");
    } else {
      notify(formatContainerApiError(t, res.error), "error");
    }
  }, [dockerServiceBusy, notify, t]);

  const handleStartDockerContainer = useCallback(
    async (name: string) => {
      setDockerBusy(name, true);
      const res = await startDockerContainer(name);
      setDockerBusy(name, false);
      if (res.kind === "success") {
        notify(t("containers.toast.dockerStarted", { name }), "success");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setDockerBusy, notify, t],
  );

  const handleStopDockerContainer = useCallback(
    async (name: string) => {
      setDockerBusy(name, true);
      const res = await stopDockerContainer(name);
      setDockerBusy(name, false);
      if (res.kind === "success") {
        notify(t("containers.toast.dockerStopped", { name }), "info");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setDockerBusy, notify, t],
  );

  const handleRemoveDockerContainer = useCallback(
    async (name: string) => {
      setDockerBusy(name, true);
      const res = await removeDockerContainer(name);
      setDockerBusy(name, false);
      if (res.kind === "success") {
        notify(t("containers.toast.dockerRemoved", { name }), "success");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setDockerBusy, notify, t],
  );

  const handleStartNativeContainer = useCallback(
    async (id: string, name: string) => {
      setNativeBusy(id, true);
      const res = await startNativeContainer(id);
      setNativeBusy(id, false);
      if (res.kind === "success") {
        notify(t("containers.toast.nativeStarted", { name }), "success");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setNativeBusy, notify, t],
  );

  const handleRestartNativeContainer = useCallback(
    async (id: string, name: string) => {
      setNativeBusy(id, true);
      const res = await restartNativeContainer(id);
      setNativeBusy(id, false);
      if (res.kind === "success") {
        notify(t("containers.toast.nativeRestarted", { name }), "success");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setNativeBusy, notify, t],
  );

  const handleStopNativeContainer = useCallback(
    async (id: string, name: string) => {
      setNativeBusy(id, true);
      const res = await stopNativeContainer(id);
      setNativeBusy(id, false);
      if (res.kind === "success") {
        notify(t("containers.toast.nativeStopped", { name }), "info");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setNativeBusy, notify, t],
  );

  const handleDeleteNativeContainer = useCallback(
    async (id: string, name: string, force: boolean) => {
      setNativeBusy(id, true);
      const res = await deleteNativeContainer(id, force);
      setNativeBusy(id, false);
      if (res.kind === "success") {
        notify(t("containers.toast.nativeDeleted", { name }), "success");
        return true;
      }
      notify(formatContainerApiError(t, res.error), "error");
      return false;
    },
    [setNativeBusy, notify, t],
  );

  const handlePullDocker = useCallback(
    async (reference: string) => {
      setPullSubmitting(true);
      const res = await pullDockerReference(reference);
      setPullSubmitting(false);
      if (res.kind === "success") {
        notify(t("containers.toast.pullStarted", { image: reference }), "success");
        return true;
      }
      notify(formatContainerApiError(t, res.error), "error");
      return false;
    },
    [notify, t],
  );

  const handlePullNative = useCallback(
    async (image: string, tag: string | null) => {
      setPullSubmitting(true);
      const res = await pullNativeImage(image, tag);
      setPullSubmitting(false);
      const display = tag ? `${image}:${tag}` : image;
      if (res.kind === "success") {
        notify(t("containers.toast.pullStarted", { image: display }), "success");
        return true;
      }
      notify(formatContainerApiError(t, res.error), "error");
      return false;
    },
    [notify, t],
  );

  const handleRemoveDockerImage = useCallback(
    async (id: string) => {
      const key = `docker-img:${id}`;
      setAssetBusy(key, true);
      const res = await removeDockerImage(id);
      setAssetBusy(key, false);
      if (res.kind === "success") {
        notify(t("containers.toast.imageRemoved"), "success");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setAssetBusy, notify, t],
  );

  const handleRemoveNativeImage = useCallback(
    async (id: string) => {
      const key = `native-img:${id}`;
      setAssetBusy(key, true);
      const res = await removeNativeImage(id);
      setAssetBusy(key, false);
      if (res.kind === "success") {
        notify(t("containers.toast.imageRemoved"), "success");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setAssetBusy, notify, t],
  );

  const handleDeleteNativeNetwork = useCallback(
    async (id: string, name: string) => {
      const key = `native-net:${id}`;
      setAssetBusy(key, true);
      const res = await deleteNativeNetwork(id);
      setAssetBusy(key, false);
      if (res.kind === "success") {
        notify(t("containers.toast.networkDeleted", { name }), "success");
      } else {
        notify(formatContainerApiError(t, res.error), "error");
      }
    },
    [setAssetBusy, notify, t],
  );

  async function handleToggleNativeNetwork(id: string, enabled: boolean) {
    const key = `native-net:${id}`;
    if (busyAssets[key]) return;
    setAssetBusy(key, true);
    try {
      const original = await fetchNativeNetwork(id);
      const result = await saveNativeNetwork(original, { enable: enabled });
      if (result.kind === "success") {
        notify(t("containers.toast.networkUpdated", { name: original.name }), "success");
      } else {
        notify(formatContainerApiError(t, result.error), "error");
      }
    } catch (error) {
      notify(formatContainerApiError(t, error), "error");
    } finally {
      setAssetBusy(key, false);
    }
  }

  const searchLabel = t(activeTab === "images" ? "containers.assets.images.search"
    : activeTab === "networks" ? "containers.assets.networks.search" : "containers.ledger.search");
  const primaryLabel = t({
    docker: "containers.docker.runContainer",
    native: "containers.native.createContainer",
    images: "containers.ledger.pull",
    networks: "containers.assets.networks.createNative",
  }[activeTab]);
  const showPrimary = activeTab !== "networks" || hasNative;
  const primaryDisabled = {
    docker: !dockerRunning, native: !bundle?.native,
    images: !dockerRunning && !bundle?.native, networks: !bundle?.native,
  }[activeTab];
  const primaryAction = {
    docker: () => openDockerRun(),
    native: () => setNativeEditor({ open: true, id: null }),
    images: () => setPullOpen((open) => !open),
    networks: () => setNativeNetModal({ open: true, id: null }),
  }[activeTab];

  return (
    <div data-slot="containers-workbench" className="min-w-0">
      <div className="min-w-0">
        <WorkspaceFrame bar={
          <WorkbenchBar
            heading={<h1 className="text-sm font-semibold text-ink">
              <GuideHoverCard
                topic="containerRuntimes"
                facts={[
                  ...(stageSummary.dockerTotal !== null ? [{
                    label: t("containers.tabs.docker"),
                    value: `${stageSummary.dockerRunning ?? 0}/${stageSummary.dockerTotal}`,
                  }] : []),
                  ...(stageSummary.nativeTotal !== null ? [{
                    label: t("containers.tabs.native"),
                    value: `${stageSummary.nativeRunning ?? 0}/${stageSummary.nativeTotal}`,
                  }] : []),
                  ...((stageSummary.registeredExits ?? 0) > 0 ? [{
                    label: t("containers.ledger.routingExit"),
                    value: String(stageSummary.registeredExits),
                  }] : []),
                ]}
              >
                {t("containers.title")}
              </GuideHoverCard>
            </h1>}
            headingMeta={<div className="flex flex-wrap gap-x-3 gap-y-1">
              {stageSummary.dockerTotal !== null && <span>
                {t("containers.stage.runningCount", { name: t("containers.tabs.docker"), running: stageSummary.dockerRunning, total: stageSummary.dockerTotal })}
              </span>}
              {stageSummary.nativeTotal !== null && <span>
                {t("containers.stage.runningCount", { name: t("containers.tabs.native"), running: stageSummary.nativeRunning, total: stageSummary.nativeTotal })}
              </span>}
            </div>}
            views={<WorkbenchViewTabs label={t("containers.tabs.label")} items={tabs.map((value) => ({ value, label: tabLabel(value) }))}
                value={activeTab} onChange={setTab} />}
            scope={activeTab === "docker" ? (
              <ScopePicker<DockerStatusFilter> value={dockerFilter} onChange={setDockerFilter} label={t("containers.docker.filterLabel")}
                options={(["all", "running", "stopped", "exits"] as const).map((value) => ({
                  value, label: t(`containers.docker.filters.${value}`),
                  count: { all: stageSummary.dockerTotal, running: stageSummary.dockerRunning,
                    stopped: stageSummary.dockerTotal === null ? null : stageSummary.dockerTotal - (stageSummary.dockerRunning ?? 0),
                    exits: stageSummary.registeredExits }[value] ?? undefined,
                }))} />
            ) : activeTab === "native" ? (
              <ScopePicker<NativeStatusFilter> value={nativeFilter} onChange={setNativeFilter} label={t("containers.native.filterLabel")}
                options={(["all", "running", "stopped"] as const).map((value) => ({
                  value, label: t(`containers.native.filters.${value}`),
                  count: { all: stageSummary.nativeTotal, running: stageSummary.nativeRunning,
                    stopped: stageSummary.nativeTotal === null ? null : stageSummary.nativeTotal - (stageSummary.nativeRunning ?? 0) }[value] ?? undefined,
                }))} />
            ) : (
              <ScopePicker<AssetScope> value={hasNative ? assetScope : "all"} onChange={setAssetScope} label={t("containers.assets.scope.label")}
                options={(hasNative ? (["all", "docker", "native"] as const) : (["all"] as const)).map((value) => ({
                  value, label: t(`containers.assets.scope.${value}`),
                }))} />
            )}
            search={<Input size="sm" ref={searchInput} id="containers-search" type="search"
              leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />}
              trailing={<kbd aria-hidden="true" className="hidden font-mono text-xs sm:inline">{"/"}</kbd>}
              aria-label={searchLabel} placeholder={searchLabel}
              value={search} onChange={(event) => setSearch(event.currentTarget.value)} />}
            actions={<>
              <ContainerWorkbenchActions summary={stageSummary} isFetching={query.isFetching} dockerServiceBusy={dockerServiceBusy}
                onRefresh={() => query.refetch()}
                onStartDocker={() => void handleStartDockerService()} onStopDocker={() => void handleStopDockerService()} />
              {showPrimary && <Tooltip content={primaryLabel}>
                <Button type="button" variant="primary" size="sm" disabled={primaryDisabled} aria-label={primaryLabel}
                  aria-expanded={activeTab === "images" ? pullOpen : undefined}
                  aria-controls={activeTab === "images" && pullOpen ? "containers-pull-form" : undefined}
                  onClick={primaryAction}>
                  {activeTab === "images" ? <Download className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
                  {primaryLabel}
                </Button>
              </Tooltip>}
            </>}
          />
        }>
          {!bundle ? <LedgerFrame label={t("containers.tabs.label")} state={{
            kind: query.isError ? "error" : "loading",
            message: t(query.isError ? "containers.errorDesc" : "containers.loading"),
            action: query.isError ? <Button type="button" size="xs" onClick={() => void query.refetch()}>{t("common.retry")}</Button> : undefined,
          }} /> : <>
            {guide === "containerNetnsExits" && activeTab === "docker" && dockerRows.length === 0 ? (
              <div className="flex items-center gap-2 border-b border-hairline bg-surface-subtle/40 px-4 py-1.5 text-xs text-muted sm:px-5">
                <GuideHoverCard topic="containerNetnsExits" facts={[]}>
                  {t("guide.containerNetnsExits.title")}
                </GuideHoverCard>
              </div>
            ) : null}
            {activeTab === "docker" ? (
              <DockerBerthsPanel rows={dockerRows} dockerState={bundle.docker.state} available={bundle.docker.containers !== null} filtered={Boolean(search.trim() || dockerFilter !== "all")}
                exitMap={dockerExitMap} busyNames={busyDockerNames}
                onStartContainer={(name) => void handleStartDockerContainer(name)}
                onStopContainer={(name) => void handleStopDockerContainer(name)}
                onRemoveContainer={(name) => void handleRemoveDockerContainer(name)} />
            ) : null}

            {activeTab === "native" && hasNative ? (
              <NativeBerthsPanel rows={nativeRows} available={Boolean(bundle.native)} filtered={Boolean(search.trim() || nativeFilter !== "all")}
                networkMap={networkMap} busyIds={busyNativeIds}
                onEditContainer={(id) => setNativeEditor({ open: true, id })}
                onInspectLogs={(target) => setNativeLogs({ open: true, target })}
                onStartContainer={(id, name) => void handleStartNativeContainer(id, name)}
                onRestartContainer={(id, name) => void handleRestartNativeContainer(id, name)}
                onStopContainer={(id, name) => void handleStopNativeContainer(id, name)}
                onDeleteContainer={handleDeleteNativeContainer} />
            ) : null}

            {activeTab === "images" || activeTab === "networks" ? (
              <ImagesNetworksPanel
                view={activeTab} search={search} scope={hasNative ? assetScope : "all"} pullOpen={pullOpen}
                docker={bundle.docker}
                native={hasNative ? bundle.native : null}
                hasNative={hasNative}
                tasks={mergedTasks}
                streaming={streams.streaming}
                pullSubmitting={pullSubmitting}
                busyAssets={busyAssets}
                onPullDocker={handlePullDocker}
                onPullNative={handlePullNative}
                onRunDockerImage={openDockerRun}
                onRemoveDockerImage={(id) => void handleRemoveDockerImage(id)}
                onRemoveNativeImage={(id) => void handleRemoveNativeImage(id)}
                onEditNativeNetwork={(id) => setNativeNetModal({ open: true, id })}
                onToggleNativeNetwork={(id, enabled) => void handleToggleNativeNetwork(id, enabled)}
                onDeleteNativeNetwork={(id, name) => void handleDeleteNativeNetwork(id, name)} />
            ) : null}
            {extraHits ? (
              <Button type="button" variant="ghost" size="xs" data-slot="containers-sibling-hits" onClick={selectSibling}>
                {t("containers.ledger.siblingHits", { count: extraHits, runtime: t(`containers.tabs.${sibling}`) })}
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </>}
        </WorkspaceFrame>
      </div>

      <DockerRunModal open={dockerRunOpen} initialImage={runImage} networks={bundle?.docker.networks ?? []}
        containers={bundle?.docker.containers ?? []} onOpenChange={setDockerRunOpen} />

      {hasNative ? (
        <>
          <NativeContainerModal
            open={nativeEditor.open}
            containerId={nativeEditor.id}
            networks={bundle?.native?.networks ?? []}
            onOpenChange={(open) => setNativeEditor((prev) => ({ ...prev, open }))}
          />

          <NativeLogsModal
            open={nativeLogs.open}
            target={nativeLogs.target}
            onOpenChange={(open) => setNativeLogs((prev) => ({ ...prev, open }))}
          />

          <NativeNetworkModal
            open={nativeNetModal.open}
            networkId={nativeNetModal.id}
            onOpenChange={(open) => setNativeNetModal((prev) => ({ ...prev, open }))}
          />
        </>
      ) : null}

    </div>
  );
}
