import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PageStateCard } from "@/components/ui/page-state";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import {
  deleteNativeContainer,
  deleteNativeNetwork,
  pullDockerReference,
  pullNativeImage,
  removeDockerContainer,
  removeDockerImage,
  removeNativeImage,
  restartNativeContainer,
  startDockerContainer,
  startDockerService,
  startNativeContainer,
  stopDockerContainer,
  stopDockerService,
  stopNativeContainer,
} from "@/lib/api/containers";
import { cn } from "@/lib/utils";
import { ContainersStage } from "./ContainersStage";
import { DockerBerthsPanel } from "./DockerBerthsPanel";
import { DockerRunModal } from "./DockerRunModal";
import { ImagesNetworksPanel } from "./ImagesNetworksPanel";
import { NativeBerthsPanel } from "./NativeBerthsPanel";
import { NativeContainerModal } from "./NativeContainerModal";
import { NativeLogsModal } from "./NativeLogsModal";
import { NativeNetworkModal } from "./NativeNetworkModal";
import { RouterTerminalDock } from "./RouterTerminalDock";
import {
  clampContainersTab,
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

  const [tab, setTab] = useState<ContainersTab>("docker");
  const activeTab = clampContainersTab(tab, hasNative);

  // Filters
  const [dockerQuery, setDockerQuery] = useState("");
  const [dockerFilter, setDockerFilter] = useState<DockerStatusFilter>("all");
  const [nativeQuery, setNativeQuery] = useState("");
  const [nativeFilter, setNativeFilter] = useState<NativeStatusFilter>("all");

  // Operational state
  const [dockerServiceBusy, setDockerServiceBusy] = useState(false);
  const [busyDockerNames, setBusyDockerNames] = useState<Record<string, boolean>>({});
  const [busyNativeIds, setBusyNativeIds] = useState<Record<string, boolean>>({});
  const [busyAssets, setBusyAssets] = useState<Record<string, boolean>>({});
  const [pullSubmitting, setPullSubmitting] = useState(false);

  // Modals & explicit opt-in Router Terminal Dock (NEVER auto-connects on load!)
  const [dockerRunOpen, setDockerRunOpen] = useState(false);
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
  const [terminalOpen, setTerminalOpen] = useState(false);

  const anyEditorOpen = dockerRunOpen || nativeEditor.open || nativeNetModal.open;

  const query = useContainersBundleQuery({
    includeNative: hasNative,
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

  const tabOptions = useMemo<SegmentedOption<ContainersTab>[]>(() => {
    const dockerCount = bundle?.docker.containers?.length;
    const nativeCount = bundle?.native?.containers.length;
    return resolveAvailableTabs(hasNative).map((value) => {
      if (value === "docker") {
        return {
          value,
          label:
            dockerCount != null
              ? `${t("containers.tabs.docker")} (${dockerCount})`
              : t("containers.tabs.docker"),
        };
      }
      if (value === "native") {
        return {
          value,
          label:
            nativeCount != null
              ? `${t("containers.tabs.native")} (${nativeCount})`
              : t("containers.tabs.native"),
        };
      }
      return { value, label: t("containers.tabs.assets") };
    });
  }, [hasNative, bundle?.docker.containers?.length, bundle?.native?.containers.length, t]);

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

  if (query.isPending && !bundle) {
    return <PageStateCard kind="loading" description={t("containers.loading")} />;
  }

  if (query.isError && !bundle) {
    return (
      <PageStateCard
        kind="error"
        title={t("containers.errorTitle")}
        description={t("containers.errorDesc")}
        retryLabel={t("common.retry")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 sm:py-5 lg:px-7",
        terminalOpen && "pb-[24rem]",
      )}
    >
      <section
        data-slot="containers-workbench"
        className="rounded-card border border-hairline bg-surface shadow-card"
      >
        <ContainersStage
          summary={stageSummary}
          hasNative={hasNative}
          isFetching={query.isFetching}
          dockerServiceBusy={dockerServiceBusy}
          terminalOpen={terminalOpen}
          onRefresh={() => void query.refetch()}
          onStartDocker={() => void handleStartDockerService()}
          onStopDocker={() => void handleStopDockerService()}
          onToggleTerminal={() => setTerminalOpen((prev) => !prev)}
        />

        {/* Segmented Runtime Berth Tabs */}
        <div
          data-slot="containers-runtime-tabs"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-2.5 sm:px-5 lg:px-6"
        >
          <SegmentedControl
            options={tabOptions}
            value={activeTab}
            onChange={setTab}
            ariaLabel={t("containers.tabs.label")}
            size="sm"
          />
        </div>

        {bundle && activeTab === "docker" ? (
          <DockerBerthsPanel
            docker={bundle.docker}
            exitMap={dockerExitMap}
            query={dockerQuery}
            statusFilter={dockerFilter}
            busyNames={busyDockerNames}
            onQueryChange={setDockerQuery}
            onStatusFilterChange={setDockerFilter}
            onOpenRunModal={() => setDockerRunOpen(true)}
            onStartDockerService={() => void handleStartDockerService()}
            onStartContainer={(name) => void handleStartDockerContainer(name)}
            onStopContainer={(name) => void handleStopDockerContainer(name)}
            onRemoveContainer={(name) => void handleRemoveDockerContainer(name)}
          />
        ) : null}

        {bundle && activeTab === "native" && hasNative ? (
          <NativeBerthsPanel
            native={bundle.native}
            query={nativeQuery}
            statusFilter={nativeFilter}
            busyIds={busyNativeIds}
            onQueryChange={setNativeQuery}
            onStatusFilterChange={setNativeFilter}
            onCreateContainer={() => setNativeEditor({ open: true, id: null })}
            onEditContainer={(id) => setNativeEditor({ open: true, id })}
            onInspectLogs={(target) => setNativeLogs({ open: true, target })}
            onStartContainer={(id, name) => void handleStartNativeContainer(id, name)}
            onRestartContainer={(id, name) => void handleRestartNativeContainer(id, name)}
            onStopContainer={(id, name) => void handleStopNativeContainer(id, name)}
            onDeleteContainer={handleDeleteNativeContainer}
          />
        ) : null}

        {bundle && activeTab === "assets" ? (
          <ImagesNetworksPanel
            docker={bundle.docker}
            native={hasNative ? bundle.native : null}
            hasNative={hasNative}
            tasks={mergedTasks}
            streaming={streams.streaming}
            pullSubmitting={pullSubmitting}
            busyAssets={busyAssets}
            onPullDocker={handlePullDocker}
            onPullNative={handlePullNative}
            onRemoveDockerImage={(id) => void handleRemoveDockerImage(id)}
            onRemoveNativeImage={(id) => void handleRemoveNativeImage(id)}
            onCreateNativeNetwork={() => setNativeNetModal({ open: true, id: null })}
            onEditNativeNetwork={(id) => setNativeNetModal({ open: true, id })}
            onDeleteNativeNetwork={(id, name) => void handleDeleteNativeNetwork(id, name)}
          />
        ) : null}
      </section>

      <DockerRunModal open={dockerRunOpen} onOpenChange={setDockerRunOpen} />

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

      {terminalOpen ? <RouterTerminalDock onClose={() => setTerminalOpen(false)} /> : null}
    </div>
  );
}
