import { useState, type FormEvent, type ReactNode } from "react";
import { Copy, Download, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Input } from "@/components/ui/input";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/toast";
import { cn, formatCompactBytes } from "@/lib/utils";
import { ContainerLedger, LedgerCell, LedgerIdentity, LedgerMessage } from "./ContainerLedger";
import {
  formatCreatedTimestamp,
  splitNativePullReference,
  type DockerStateBundle,
  type MergedPullTask,
  type NativeStateBundle,
  type PullRuntimeKind,
} from "./containers-workbench-model";

interface ImagesNetworksPanelProps {
  view: "images" | "networks";
  docker: DockerStateBundle;
  native: NativeStateBundle | null;
  hasNative: boolean;
  tasks: readonly MergedPullTask[];
  streaming: boolean;
  pullSubmitting: boolean;
  busyAssets: Record<string, boolean>;
  onPullDocker: (reference: string) => Promise<boolean>;
  onPullNative: (image: string, tag: string | null) => Promise<boolean>;
  onRunDockerImage: (reference: string) => void;
  onRemoveDockerImage: (id: string) => void;
  onRemoveNativeImage: (id: string) => void;
  onCreateNativeNetwork: () => void;
  onEditNativeNetwork: (id: string) => void;
  onToggleNativeNetwork: (id: string, enabled: boolean) => void;
  onDeleteNativeNetwork: (id: string, name: string) => void;
}

interface AssetConfirmation {
  kind: "image" | "network";
  name: string;
  confirm: () => void;
}

export function ImagesNetworksPanel({
  view, docker, native, hasNative, tasks, streaming, pullSubmitting, busyAssets, onPullDocker, onPullNative,
  onRunDockerImage, onRemoveDockerImage, onRemoveNativeImage, onCreateNativeNetwork, onEditNativeNetwork,
  onToggleNativeNetwork, onDeleteNativeNetwork,
}: ImagesNetworksPanelProps) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const [runtime, setRuntime] = useState<PullRuntimeKind>("docker");
  const [dockerRef, setDockerRef] = useState("");
  const [nativeRef, setNativeRef] = useState("");
  const [confirmation, setConfirmation] = useState<AssetConfirmation | null>(null);
  const missing = t("containers.ledger.missing");
  const effectiveRuntime = hasNative ? runtime : "docker";
  const pullingDocker = effectiveRuntime === "docker";
  const value = pullingDocker ? dockerRef : nativeRef;
  const canPull = value.trim() && !pullSubmitting && (pullingDocker ? docker.state === "running" : Boolean(native));
  const actions = t("containers.ledger.actions");
  const nameLabel = t("containers.ledger.name");
  const networkConfirmation = confirmation?.kind === "network";
  const confirmationLabel = networkConfirmation ? "containers.assets.networks.delete" : "containers.assets.images.remove";

  async function pull(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPull) return;
    const reference = value.trim();
    if (pullingDocker) {
      if (await onPullDocker(reference)) setDockerRef((current) => current === value ? "" : current);
    } else {
      const { image, tag } = splitNativePullReference(reference);
      if (await onPullNative(image, tag)) setNativeRef((current) => current === value ? "" : current);
    }
  }

  function copyItem(id: string) {
    return {
      id: "copy",
      label: t("containers.ledger.copyId"),
      icon: Copy,
      onSelect: () => void navigator.clipboard.writeText(id).then(
        () => notify(t("containers.ledger.copiedId"), "success"),
        () => notify(t("containers.ledger.copyFailed"), "error"),
      ),
    };
  }

  function imageMenu(id: string, name: string, nativeImage = false) {
    return <RowActionMenu label={t("containers.ledger.rowActions", { name })} items={[
      copyItem(id),
      { id: "remove", label: t("containers.assets.images.remove"), icon: Trash2, tone: "danger",
        disabled: busyAssets[`${nativeImage ? "native" : "docker"}-img:${id}`], onSelect: () => setConfirmation({
          kind: "image", name, confirm: () => (nativeImage ? onRemoveNativeImage : onRemoveDockerImage)(id),
        }) },
    ]} />;
  }

  return (
    <>
      {view === "images" ? (
        <>
          <form onSubmit={(event) => void pull(event)} data-slot="containers-pull-bar"
            className="flex min-h-10 min-w-0 flex-wrap items-center gap-2 px-3 sm:flex-nowrap sm:px-4">
            {hasNative ? (
              <div className="w-32 shrink-0">
                <SegmentedControl variant="field" className="[&>button]:whitespace-nowrap" value={effectiveRuntime} onChange={setRuntime}
                  ariaLabel={t("containers.assets.pull.runtimeLabel")} options={[
                    { value: "docker", label: t("containers.assets.pull.runtimeDocker") },
                    { value: "native", label: t("containers.assets.pull.runtimeNative") },
                  ]} />
              </div>
            ) : null}
            <Input id="container-image-reference" aria-label={t("containers.ledger.reference")} placeholder={t("containers.ledger.pullReference")}
              className="min-w-32 flex-1 [&_input]:font-mono" value={value} spellCheck={false}
              onChange={(event) => (pullingDocker ? setDockerRef : setNativeRef)(event.currentTarget.value)}
              trailing={pullingDocker ? <GuideHoverCard topic="dockerRegistryPorts" facts={[]} triggerSlot="field-hint" /> : undefined} />
            <Button type="submit" variant="primary" size="sm" data-action="submit-image-pull" disabled={!canPull}>
              <Download className="size-3.5" aria-hidden="true" />
              {t(pullSubmitting ? "containers.assets.pull.submitting" : "containers.ledger.pull")}
            </Button>
          </form>
          <PullTasks tasks={tasks} streaming={streaming} />
          <AssetHeading title={t("containers.assets.images.dockerTitle")} />
          {!docker.images?.length ? (
            <LedgerMessage>{t(docker.images ? "containers.assets.images.empty" : "containers.assets.images.dockerUnavailable")}</LedgerMessage>
          ) : (
            <ContainerLedger kind="docker-images" label={t("containers.assets.images.dockerTitle")} columns={[
              t("containers.ledger.reference"), t("containers.assets.images.digest"), t("containers.assets.images.size"),
              t("containers.assets.images.created"), t("containers.ledger.usedBy"), actions,
            ]}>
              {docker.images.map((image) => {
                const reference = image.tags[0] ?? t("containers.assets.images.untagged");
                const size = formatCompactBytes(image.bytes);
                return <div key={image.id} role="row" className="container-ledger-row text-[13px]">
                  <LedgerIdentity name={<TruncateMiddle value={reference} maxLen={46} />} detail={image.tags.slice(1).join(", ")} />
                  <LedgerCell className="text-xs"><TruncateMiddle value={image.digests[0] ?? image.id} maxLen={24} mono tone="muted" className="block" /></LedgerCell>
                  <LedgerCell className="truncate font-mono text-xs">{image.bytes === null ? missing : `${size.value} ${size.unit}`}</LedgerCell>
                  <LedgerCell className="truncate font-mono text-xs text-muted">{formatCreatedTimestamp(image.createdSeconds, i18n.language) ?? missing}</LedgerCell>
                  <LedgerCell className="font-mono text-xs text-muted">{image.containers ?? missing}</LedgerCell>
                  <LedgerCell className="flex items-center gap-1">
                    <Tooltip content={t("containers.docker.runContainer")}>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("containers.docker.runContainer")}
                        disabled={docker.state !== "running"} onClick={() => onRunDockerImage(image.tags[0] ?? image.id)}>
                        <Play className="size-3.5" aria-hidden="true" />
                      </Button>
                    </Tooltip>
                    {imageMenu(image.id, reference)}
                  </LedgerCell>
                </div>;
              })}
            </ContainerLedger>
          )}

          {hasNative ? (
            <>
              <AssetHeading title={t("containers.assets.images.nativeTitle")} />
              {!native?.images?.length ? (
                <LedgerMessage>{t(native?.images ? "containers.assets.images.empty" : "containers.assets.images.nativeUnavailable")}</LedgerMessage>
              ) : (
                <ContainerLedger kind="native-images" label={t("containers.assets.images.nativeTitle")} columns={[
                  t("containers.ledger.reference"), t("containers.ledger.id"), actions,
                ]}>
                  {native.images.map((image) => {
                    const reference = image.references[0] ?? t("containers.assets.images.untagged");
                    return <div key={image.id} role="row" className="container-ledger-row text-[13px]">
                      <LedgerIdentity name={<TruncateMiddle value={reference} maxLen={46} />} detail={image.references.slice(1).join(", ")} />
                      <LedgerCell className="text-xs"><TruncateMiddle value={image.id} maxLen={25} mono tone="muted" className="block" /></LedgerCell>
                      <LedgerCell>{imageMenu(image.id, reference, true)}</LedgerCell>
                    </div>;
                  })}
                </ContainerLedger>
              )}
            </>
          ) : null}
        </>
      ) : (
        <>
          <AssetHeading title={t("containers.assets.networks.dockerTitle")} />
          {!docker.networks?.length ? (
            <LedgerMessage>{t(docker.networks ? "containers.assets.networks.emptyDocker" : "containers.assets.networks.dockerUnavailable")}</LedgerMessage>
          ) : (
            <ContainerLedger kind="docker-networks" label={t("containers.assets.networks.dockerTitle")} columns={[
              nameLabel, t("containers.ledger.driver"), t("containers.assets.networks.iface"),
              t("containers.assets.networks.subnet"), t("containers.assets.networks.members"), actions,
            ]}>
              {docker.networks.map((network) => (
                <div key={network.id} role="row" className="container-ledger-row text-[13px]">
                  <LedgerIdentity name={network.name} />
                  <LedgerCell className="truncate text-muted">{network.driver ?? missing}</LedgerCell>
                  <LedgerCell className="truncate font-mono text-xs text-muted">{network.iface ?? missing}</LedgerCell>
                  <LedgerCell className="font-mono text-xs text-muted">
                    <div className="truncate">{network.subnet ?? missing}</div>
                    {network.gateway ? <div className="truncate">{network.gateway}</div> : null}
                  </LedgerCell>
                  <LedgerCell>
                    {network.members.length ? (
                      <ChipOverflow maxVisible={3} items={network.members.map((member, index) => ({
                        key: `${member}:${index}`,
                        content: <span className="block rounded-badge bg-surface-subtle px-1.5 py-0.5 text-xs"><TruncateMiddle value={member} maxLen={15} tone="muted" /></span>,
                      }))} />
                    ) : <span className="text-muted">{missing}</span>}
                  </LedgerCell>
                  <LedgerCell><RowActionMenu label={t("containers.ledger.rowActions", { name: network.name })} items={[copyItem(network.id)]} /></LedgerCell>
                </div>
              ))}
            </ContainerLedger>
          )}

          {hasNative ? (
            <>
              <AssetHeading title={t("containers.assets.networks.nativeTitle")} action={
                <Button type="button" variant="secondary" size="xs" disabled={!native} onClick={onCreateNativeNetwork}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t("containers.assets.networks.createNative")}
                </Button>
              } />
              {!native?.networks?.length ? (
                <LedgerMessage>{t(native?.networks ? "containers.assets.networks.emptyNative" : "containers.assets.networks.nativeUnavailable")}</LedgerMessage>
              ) : (
                <ContainerLedger kind="native-networks" label={t("containers.assets.networks.nativeTitle")} columns={[
                  nameLabel, t("containers.ledger.bridge"), t("containers.assets.networks.gateway"),
                  t("containers.assets.networks.enabled"), actions,
                ]}>
                  {native.networks.map((network) => {
                    const { id, name } = network;
                    const busy = !id || busyAssets[`native-net:${id}`];
                    return (
                      <div key={id ?? name} role="row" className="container-ledger-row text-[13px]">
                        <LedgerIdentity name={network.name} />
                        <LedgerCell className="truncate font-mono text-xs text-muted">{network.bridge}</LedgerCell>
                        <LedgerCell className="truncate font-mono text-xs text-muted">{`${network.gateway}/${network.prefix}`}</LedgerCell>
                        <LedgerCell>
                          <Switch size="sm" checked={network.enabled} disabled={busy}
                            aria-label={t("containers.ledger.enableNetwork", { name: network.name })}
                            onCheckedChange={(enabled) => { if (id) onToggleNativeNetwork(id, enabled); }} />
                        </LedgerCell>
                        <LedgerCell className="flex items-center gap-1">
                          <Tooltip content={t("containers.assets.networks.edit")}>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("containers.assets.networks.edit")}
                              disabled={busy} onClick={() => { if (id) onEditNativeNetwork(id); }}>
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          </Tooltip>
                          <RowActionMenu label={t("containers.ledger.rowActions", { name: network.name })} items={id ? [
                            copyItem(id),
                            { id: "delete", label: t("containers.assets.networks.delete"), icon: Trash2, tone: "danger",
                              disabled: busy, onSelect: () => setConfirmation({
                                kind: "network", name: network.name, confirm: () => onDeleteNativeNetwork(id, name),
                              }) },
                          ] : []} />
                        </LedgerCell>
                      </div>
                    );
                  })}
                </ContainerLedger>
              )}
            </>
          ) : null}
        </>
      )}
      <ConfirmDialog open={Boolean(confirmation)} onOpenChange={(open) => { if (!open) setConfirmation(null); }}
        title={t(`${confirmationLabel}Title`, { name: confirmation?.name ?? "" })}
        description={t(`${confirmationLabel}Desc`)} confirmLabel={t(`${confirmationLabel}Confirm`)}
        onConfirm={() => confirmation?.confirm()} />
    </>
  );
}

function AssetHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-1.5 border-y border-hairline px-3 py-0.5 sm:px-4">
      <h2 className="text-[13px] font-semibold">{title}</h2>
      {action}
    </div>
  );
}

function PullTasks({ tasks, streaming }: Pick<ImagesNetworksPanelProps, "tasks" | "streaming">) {
  const { t } = useTranslation();
  if (!tasks.length) return null;
  return (
    <ul data-slot="pull-tasks-strip" className="divide-y divide-hairline" aria-label={t("containers.stage.pullTasks")}>
      {tasks.map((task) => {
        const state = task.failed ? "failed" : task.complete ? "complete" : "pulling";
        const percent = task.progress?.percent ?? null;
        const stateLabel = t(`containers.assets.pull.status.${state}`);
        return (
          <li key={task.key} data-slot="pull-task-row" data-status={state} className="relative flex min-h-10 items-center gap-2 px-3 text-xs sm:px-4">
            <StatusDot size="sm" tone={task.failed ? "danger" : task.complete ? "healthy" : "download"} />
            <TruncateMiddle value={task.image} maxLen={45} mono className="flex-1" />
            <span className="hidden text-muted sm:inline">{t(`containers.tabs.${task.runtime}`)}</span>
            {state === "pulling" ? <span className="hidden text-muted md:inline">{t(streaming ? "containers.assets.pull.liveStream" : "containers.assets.pull.pollingMode")}</span> : null}
            {task.progress?.totalLayers ? <span className="hidden whitespace-nowrap text-muted sm:inline">{t("containers.assets.pull.layersProgress", { done: task.progress.completedLayers, total: task.progress.totalLayers })}</span> : null}
            <span className={cn("shrink-0", task.failed ? "text-danger" : "text-muted")}>{stateLabel}</span>
            {state === "pulling" ? (
              <div role="progressbar" aria-label={task.image} aria-valuenow={percent ?? undefined}
                className={cn("absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-surface-subtle", percent === null && "container-pull-indeterminate")}>
                {percent !== null ? <div className="h-full bg-accent" style={{ width: `${percent}%` }} /> : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
