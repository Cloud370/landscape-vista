import { useMemo, useState, type FormEvent } from "react";
import {
  Download,
  HardDrive,
  Layers,
  Network,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MeterBar } from "@/components/ui/meter-bar";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, formatBytesInline } from "@/lib/utils";
import {
  compactImageDigest,
  formatCreatedTimestamp,
  type DockerStateBundle,
  type MergedPullTask,
  type NativeStateBundle,
  type PullRuntimeKind,
} from "./containers-workbench-model";

interface ImagesNetworksPanelProps {
  docker: DockerStateBundle;
  native: NativeStateBundle | null;
  hasNative: boolean;
  tasks: readonly MergedPullTask[];
  streaming: boolean;
  pullSubmitting: boolean;
  busyAssets: Readonly<Record<string, boolean>>;
  onPullDocker: (reference: string) => Promise<boolean>;
  onPullNative: (image: string, tag: string | null) => Promise<boolean>;
  onRemoveDockerImage: (id: string) => void;
  onRemoveNativeImage: (id: string) => void;
  onCreateNativeNetwork: () => void;
  onEditNativeNetwork: (id: string) => void;
  onDeleteNativeNetwork: (id: string, name: string) => void;
}

export function ImagesNetworksPanel({
  docker,
  native,
  hasNative,
  tasks,
  streaming,
  pullSubmitting,
  busyAssets,
  onPullDocker,
  onPullNative,
  onRemoveDockerImage,
  onRemoveNativeImage,
  onCreateNativeNetwork,
  onEditNativeNetwork,
  onDeleteNativeNetwork,
}: ImagesNetworksPanelProps) {
  const { t, i18n } = useTranslation();

  const [pullRuntime, setPullRuntime] = useState<PullRuntimeKind>("docker");
  const [dockerRef, setDockerRef] = useState("");
  const [nativeImage, setNativeImage] = useState("");
  const [nativeTag, setNativeTag] = useState("");

  const effectiveRuntime: PullRuntimeKind = hasNative ? pullRuntime : "docker";

  const runtimeOptions = useMemo<SegmentedOption<PullRuntimeKind>[]>(
    () => [
      { value: "docker", label: t("containers.assets.pull.runtimeDocker") },
      { value: "native", label: t("containers.assets.pull.runtimeNative") },
    ],
    [t],
  );

  async function handlePullSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pullSubmitting) return;
    if (effectiveRuntime === "docker") {
      const ref = dockerRef.trim();
      if (!ref) return;
      const ok = await onPullDocker(ref);
      if (ok) setDockerRef("");
    } else {
      const image = nativeImage.trim();
      if (!image) return;
      const ok = await onPullNative(image, nativeTag.trim() || null);
      if (ok) {
        setNativeImage("");
        setNativeTag("");
      }
    }
  }

  return (
    <div data-slot="containers-assets-panel" className="min-w-0 divide-y divide-hairline">
      {/* 1. Live Image Pull Pipeline */}
      <section data-slot="image-pull-pipeline" className="space-y-3 bg-surface-subtle/25 p-4 sm:p-5 lg:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Download className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("containers.assets.pull.title")}</span>
            </h2>
            <p className="text-xs text-muted">{t("containers.assets.pull.subtitle")}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Badge variant={streaming ? "healthy" : "neutral"} size="sm" dot={streaming}>
              {t(
                streaming
                  ? "containers.assets.pull.liveStream"
                  : "containers.assets.pull.pollingMode",
              )}
            </Badge>

            {hasNative ? (
              <SegmentedControl
                options={runtimeOptions}
                value={effectiveRuntime}
                onChange={setPullRuntime}
                ariaLabel={t("containers.assets.pull.runtimeLabel")}
                size="xs"
              />
            ) : null}
          </div>
        </div>

        <form
          onSubmit={(e) => void handlePullSubmit(e)}
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          {effectiveRuntime === "docker" ? (
            <Input
              id="pull-docker-ref"
              aria-label={t("containers.assets.pull.dockerRefPlaceholder")}
              value={dockerRef}
              placeholder={t("containers.assets.pull.dockerRefPlaceholder")}
              disabled={docker.state !== "running" || pullSubmitting}
              onChange={(e) => setDockerRef(e.currentTarget.value)}
              className="flex-1"
            />
          ) : (
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
              <Input
                id="pull-native-image"
                aria-label={t("containers.assets.pull.nativeImagePlaceholder")}
                value={nativeImage}
                placeholder={t("containers.assets.pull.nativeImagePlaceholder")}
                disabled={pullSubmitting}
                onChange={(e) => setNativeImage(e.currentTarget.value)}
                className="flex-1"
              />
              <Input
                id="pull-native-tag"
                aria-label={t("containers.assets.pull.nativeTagPlaceholder")}
                value={nativeTag}
                placeholder={t("containers.assets.pull.nativeTagPlaceholder")}
                disabled={pullSubmitting}
                onChange={(e) => setNativeTag(e.currentTarget.value)}
                className="sm:w-48"
              />
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            data-action="submit-image-pull"
            disabled={
              pullSubmitting ||
              (effectiveRuntime === "docker"
                ? docker.state !== "running" || !dockerRef.trim()
                : !nativeImage.trim())
            }
          >
            <Download className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            <span>
              {pullSubmitting
                ? t("containers.assets.pull.submitting")
                : t("containers.assets.pull.submit")}
            </span>
          </Button>
        </form>

        {effectiveRuntime === "docker" ? (
          <p className="text-[0.6875rem] text-hint">{t("containers.assets.pull.dockerRefHint")}</p>
        ) : null}

        {/* Active & Recent Tasks Strip */}
        <div data-slot="pull-tasks-strip" className="pt-1">
          {tasks.length === 0 ? (
            <p className="text-xs text-hint">{t("containers.assets.pull.emptyTasks")}</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 2xl:grid-cols-3">
              {tasks.map((task) => {
                const statusKey = task.failed
                  ? "failed"
                  : task.complete
                    ? "complete"
                    : "pulling";
                const dotTone = task.failed ? "danger" : task.complete ? "healthy" : "download";

                return (
                  <div
                    key={task.key}
                    data-slot="pull-task-card"
                    data-runtime={task.runtime}
                    data-status={statusKey}
                    className="space-y-1.5 rounded-control border border-hairline bg-surface px-3 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Badge
                          variant={task.runtime === "docker" ? "accent" : "neutral"}
                          size="sm"
                        >
                          {t(
                            task.runtime === "docker"
                              ? "containers.assets.pull.runtimeDocker"
                              : "containers.assets.pull.runtimeNative",
                          )}
                        </Badge>
                        <Tooltip content={task.image}>
                          <span className="truncate font-mono font-medium text-ink">
                            {task.image}
                          </span>
                        </Tooltip>
                      </div>

                      <span className="inline-flex shrink-0 items-center gap-1.5 font-medium whitespace-nowrap">
                        <StatusDot tone={dotTone} size="sm" pulse={task.failed} />
                        <span
                          className={cn(
                            task.failed
                              ? "text-danger"
                              : task.complete
                                ? "text-healthy"
                                : "text-download",
                          )}
                        >
                          {t(`containers.assets.pull.status.${statusKey}`)}
                        </span>
                      </span>
                    </div>

                    {task.progress ? (
                      <div className="space-y-1 tabular-nums">
                        {task.progress.percent !== null ? (
                          <MeterBar tone="download" size="md" percent={task.progress.percent} />
                        ) : null}
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.6875rem] text-muted">
                          <span>
                            {t("containers.assets.pull.layersProgress", {
                              done: task.progress.completedLayers,
                              total: task.progress.totalLayers,
                            })}
                          </span>
                          {task.progress.bytesCurrent !== null && task.progress.bytesTotal !== null ? (
                            <span>
                              {formatBytesInline(task.progress.bytesCurrent)} /{" "}
                              {formatBytesInline(task.progress.bytesTotal)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 2. Image Catalogs */}
      <section data-slot="images-catalog-section" className="space-y-5 p-4 sm:p-5 lg:p-6">
        {/* Docker Images */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Layers className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("containers.assets.images.dockerTitle")}</span>
            </h3>
            {docker.images ? (
              <span className="font-mono text-xs text-hint tabular-nums">
                {t("containers.assets.images.count", { count: docker.images.length })}
              </span>
            ) : null}
          </div>

          {docker.images === null ? (
            <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-muted">
              {t("containers.assets.images.dockerUnavailable")}
            </p>
          ) : docker.images.length === 0 ? (
            <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-hint">
              {t("containers.assets.images.empty")}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {docker.images.map((img) => {
                const primaryName = img.tags[0] ?? compactImageDigest(img.id);
                const busy = Boolean(busyAssets[`docker-img:${img.id}`]);
                const createdText = formatCreatedTimestamp(img.createdSeconds, i18n.language);

                const removeTrigger = (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    data-action="remove-docker-image"
                    disabled={busy}
                  >
                    <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
                    <span className="text-danger">{t("containers.assets.images.remove")}</span>
                  </Button>
                );

                return (
                  <article
                    key={img.id}
                    data-slot="docker-image-card"
                    className="flex min-w-0 flex-col justify-between overflow-hidden rounded-card border border-hairline bg-surface"
                  >
                    <div className="space-y-2.5 p-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {img.tags.length > 0 ? (
                          img.tags.map((tag) => (
                            <Tooltip key={tag} content={tag}>
                              <span className="max-w-full truncate rounded-badge border border-hairline bg-surface-subtle px-2 py-0.5 font-mono text-xs font-medium text-ink">
                                {tag}
                              </span>
                            </Tooltip>
                          ))
                        ) : (
                          <Badge variant="neutral" size="sm">
                            {t("containers.assets.images.untagged")}
                          </Badge>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-control bg-surface-subtle/45 px-2.5 py-2 text-xs tabular-nums">
                        <div>
                          <span className="block text-[0.6875rem] text-hint">
                            {t("containers.assets.images.size")}
                          </span>
                          <span className="font-mono font-medium text-ink">
                            {formatBytesInline(img.bytes)}
                          </span>
                        </div>

                        <div>
                          <span className="block text-[0.6875rem] text-hint">
                            {t("containers.assets.images.refs")}
                          </span>
                          {img.containers === null ? (
                            <Tooltip content={t("containers.assets.images.refsUnknownTooltip")}>
                              <span
                                data-slot="docker-image-refs-unknown"
                                className="inline-block font-mono text-hint"
                              >
                                {t("containers.assets.images.refsUnknown")}
                              </span>
                            </Tooltip>
                          ) : (
                            <span className="font-mono font-medium text-ink">
                              {t("containers.assets.images.refsCount", { count: img.containers })}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-hint">
                        <CopyChip
                          value={img.id}
                          display={compactImageDigest(img.id)}
                          copyLabel={t("collection.copyValue", { value: img.id })}
                          copiedLabel={t("collection.copied")}
                        />
                        {createdText ? <span className="tabular-nums">{createdText}</span> : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-end border-t border-hairline bg-surface-subtle/25 px-3 py-1.5">
                      <ConfirmDialog
                        trigger={removeTrigger}
                        title={t("containers.assets.images.removeTitle", { name: primaryName })}
                        description={t("containers.assets.images.removeDesc")}
                        confirmLabel={t("containers.assets.images.removeConfirm")}
                        onConfirm={() => onRemoveDockerImage(img.id)}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Native Images (strictly capability-gated) */}
        {hasNative ? (
          <div className="space-y-3 border-t border-hairline pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <HardDrive className="size-4 shrink-0 text-upload" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("containers.assets.images.nativeTitle")}</span>
              </h3>
              {native?.images ? (
                <span className="font-mono text-xs text-hint tabular-nums">
                  {t("containers.assets.images.count", { count: native.images.length })}
                </span>
              ) : null}
            </div>

            {!native?.images ? (
              <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-muted">
                {t("containers.assets.images.nativeUnavailable")}
              </p>
            ) : native.images.length === 0 ? (
              <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-hint">
                {t("containers.assets.images.empty")}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {native.images.map((img) => {
                  const primaryName = img.references[0] ?? compactImageDigest(img.id);
                  const busy = Boolean(busyAssets[`native-img:${img.id}`]);

                  const removeTrigger = (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      data-action="remove-native-image"
                      disabled={busy}
                    >
                      <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
                      <span className="text-danger">{t("containers.assets.images.remove")}</span>
                    </Button>
                  );

                  return (
                    <article
                      key={img.id}
                      data-slot="native-image-card"
                      className="flex min-w-0 flex-col justify-between overflow-hidden rounded-card border border-hairline bg-surface"
                    >
                      <div className="space-y-2.5 p-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {img.references.length > 0 ? (
                            img.references.map((ref) => (
                              <Tooltip key={ref} content={ref}>
                                <span className="max-w-full truncate rounded-badge border border-upload/25 bg-upload/10 px-2 py-0.5 font-mono text-xs font-medium text-ink">
                                  {ref}
                                </span>
                              </Tooltip>
                            ))
                          ) : (
                            <Badge variant="neutral" size="sm">
                              {t("containers.assets.images.untagged")}
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-hint">
                          <span>{t("containers.assets.images.digest")}</span>
                          <CopyChip
                            value={img.id}
                            display={compactImageDigest(img.id)}
                            copyLabel={t("collection.copyValue", { value: img.id })}
                            copiedLabel={t("collection.copied")}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end border-t border-hairline bg-surface-subtle/25 px-3 py-1.5">
                        <ConfirmDialog
                          trigger={removeTrigger}
                          title={t("containers.assets.images.removeTitle", { name: primaryName })}
                          description={t("containers.assets.images.removeDesc")}
                          confirmLabel={t("containers.assets.images.removeConfirm")}
                          onConfirm={() => onRemoveNativeImage(img.id)}
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* 3. Networks View */}
      <section data-slot="networks-catalog-section" className="space-y-5 p-4 sm:p-5 lg:p-6">
        {/* Docker Networks */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Network className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("containers.assets.networks.dockerTitle")}</span>
            </h3>
            {docker.networks ? (
              <span className="font-mono text-xs text-hint tabular-nums">
                {t("containers.assets.networks.count", { count: docker.networks.length })}
              </span>
            ) : null}
          </div>

          {docker.networks === null ? (
            <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-muted">
              {t("containers.assets.networks.dockerUnavailable")}
            </p>
          ) : docker.networks.length === 0 ? (
            <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-hint">
              {t("containers.assets.networks.emptyDocker")}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {docker.networks.map((net) => (
                <article
                  key={net.id}
                  data-slot="docker-network-card"
                  className="space-y-2.5 rounded-card border border-hairline bg-surface p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="truncate font-mono text-sm font-semibold text-ink">{net.name}</h4>
                    {net.driver ? (
                      <Badge variant="neutral" size="sm">
                        {net.driver}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-control bg-surface-subtle/45 px-2.5 py-2 text-xs tabular-nums">
                    <div className="min-w-0">
                      <span className="block text-[0.6875rem] text-hint">
                        {t("containers.assets.networks.iface")}
                      </span>
                      <span className="block truncate font-mono text-ink">{net.iface}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[0.6875rem] text-hint">
                        {t("containers.assets.networks.subnet")}
                      </span>
                      <span className="block truncate font-mono text-ink">
                        {net.subnet ?? "--"}
                      </span>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <span className="block text-[0.6875rem] text-hint">
                        {t("containers.assets.networks.gateway")}
                      </span>
                      <span className="block truncate font-mono text-ink">
                        {net.gateway ?? "--"}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[0.6875rem] font-medium text-muted">
                      {t("containers.assets.networks.members")}
                    </span>
                    {net.members.length === 0 ? (
                      <p className="text-xs text-hint">
                        {t("containers.assets.networks.noMembers")}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {net.members.map((member) => (
                          <span
                            key={member}
                            data-slot="docker-network-member"
                            className="rounded-badge border border-accent/25 bg-accent-soft/60 px-2 py-0.5 font-mono text-[0.6875rem] font-medium text-accent"
                          >
                            {member}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        {/* Native Bridge Networks (full CRUD, strictly capability-gated) */}
        {hasNative ? (
          <div className="space-y-3 border-t border-hairline pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Network className="size-4 shrink-0 text-upload" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("containers.assets.networks.nativeTitle")}</span>
                </h3>
                {native?.networks ? (
                  <span className="font-mono text-xs text-hint tabular-nums">
                    {t("containers.assets.networks.count", { count: native.networks.length })}
                  </span>
                ) : null}
              </div>

              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-action="create-native-network"
                onClick={onCreateNativeNetwork}
              >
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("containers.assets.networks.createNative")}</span>
              </Button>
            </div>

            {!native?.networks ? (
              <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-muted">
                {t("containers.assets.networks.nativeUnavailable")}
              </p>
            ) : native.networks.length === 0 ? (
              <p className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-3.5 py-4 text-xs text-hint">
                {t("containers.assets.networks.emptyNative")}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {native.networks.map((net) => {
                  const busy = Boolean(net.id && busyAssets[`native-net:${net.id}`]);
                  const deleteTrigger = (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      data-action="delete-native-network"
                      disabled={busy || !net.id}
                    >
                      <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
                      <span className="text-danger">{t("containers.assets.networks.delete")}</span>
                    </Button>
                  );

                  return (
                    <article
                      key={net.id ?? net.name}
                      data-slot="native-network-card"
                      className="flex min-w-0 flex-col justify-between overflow-hidden rounded-card border border-hairline bg-surface"
                    >
                      <div className="space-y-2.5 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="truncate font-mono text-sm font-semibold text-ink">
                            {net.name}
                          </h4>
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                            <StatusDot
                              tone={net.enabled ? "healthy" : "hint"}
                              size="sm"
                              hollow={!net.enabled}
                            />
                            <span className={net.enabled ? "text-healthy" : "text-hint"}>
                              {t(
                                net.enabled
                                  ? "containers.assets.networks.enabled"
                                  : "containers.assets.networks.disabled",
                              )}
                            </span>
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 rounded-control bg-surface-subtle/45 px-2.5 py-2 text-xs tabular-nums">
                          <div className="min-w-0">
                            <span className="block text-[0.6875rem] text-hint">
                              {t("containers.assets.networks.iface")}
                            </span>
                            <span className="block truncate font-mono text-ink">{net.bridge}</span>
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[0.6875rem] text-hint">
                              {t("containers.assets.networks.gateway")}
                            </span>
                            <span className="block truncate font-mono text-ink">
                              {`${net.gateway}/${net.prefix}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-1 border-t border-hairline bg-surface-subtle/25 px-3 py-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          data-action="edit-native-network"
                          disabled={busy || !net.id}
                          onClick={() => net.id && onEditNativeNetwork(net.id)}
                        >
                          <Pencil className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                          <span>{t("containers.assets.networks.edit")}</span>
                        </Button>

                        {net.id ? (
                          <ConfirmDialog
                            trigger={deleteTrigger}
                            title={t("containers.assets.networks.deleteTitle", { name: net.name })}
                            description={t("containers.assets.networks.deleteDesc")}
                            confirmLabel={t("containers.assets.networks.deleteConfirm")}
                            onConfirm={() => net.id && onDeleteNativeNetwork(net.id, net.name)}
                          />
                        ) : (
                          deleteTrigger
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
