import type {
  fetchContainersBundle,
  fetchNativeContainer,
  fetchNativeLogs,
  fetchNativeNetwork,
  runDockerCommand,
} from "@/lib/api/containers";

export type ContainersBundle = Awaited<ReturnType<typeof fetchContainersBundle>>;
export type DockerStateBundle = ContainersBundle["docker"];
export type NativeStateBundle = NonNullable<ContainersBundle["native"]>;
type ContainerExitItem = ContainersBundle["exits"][number];
export type DockerContainerItem = NonNullable<DockerStateBundle["containers"]>[number];
type DockerTaskItem = NonNullable<DockerStateBundle["tasks"]>[number];
export type NativeContainerItem = NativeStateBundle["containers"][number];
export type NativeNetworkItem = NonNullable<NativeStateBundle["networks"]>[number];
type NativeTaskItem = NonNullable<NativeStateBundle["tasks"]>[number];
type NativeContainerDetail = Awaited<ReturnType<typeof fetchNativeContainer>>;
export type NativeContainerSpec = NativeContainerDetail["container"];
export type NativeNetworkSpec = Awaited<ReturnType<typeof fetchNativeNetwork>>;
export type DockerCmdSpec = Parameters<typeof runDockerCommand>[0];
export type NativeLogsResult = Awaited<ReturnType<typeof fetchNativeLogs>>;

export type ContainersTab = "docker" | "native" | "images" | "networks";
export type DockerStatusFilter = "all" | "running" | "stopped" | "exits";
export type NativeStatusFilter = "all" | "running" | "stopped";
export type PullRuntimeKind = "docker" | "native";

export interface DockerExitLookup {
  registered: boolean | null;
  target: { t: "netns"; container_name: string } | null;
}

export interface PullTaskProgress {
  completedLayers: number;
  totalLayers: number;
  bytesCurrent: number | null;
  bytesTotal: number | null;
  percent: number | null;
}

export interface MergedPullTask {
  key: string;
  id: string;
  runtime: PullRuntimeKind;
  image: string;
  complete: boolean;
  failed: boolean;
  digest: string | null;
  progress: PullTaskProgress | null;
  layers?: Record<string, { current?: number; total?: number }>;
}

export interface ShipyardStageSummary {
  dockerState: DockerStateBundle["state"];
  dockerRunning: number | null;
  dockerTotal: number | null;
  nativeRunning: number | null;
  nativeTotal: number | null;
  registeredExits: number | null;
  activePullTasks: number;
  totalPullTasks: number;
}

interface LogTailSummary {
  isEmpty: boolean;
  page: number;
  pages: number;
  lineCount: number;
  canGoOlder: boolean;
  canGoNewer: boolean;
  atLimit: boolean;
  tailBytes: number;
}

export interface KeyValueDraftRow {
  uid: string;
  key: string;
  value: string;
}

export function resolveAvailableTabs(hasNative: boolean): readonly ContainersTab[] {
  return hasNative ? ["docker", "native", "images", "networks"] : ["docker", "images", "networks"];
}

export function clampContainersTab(current: ContainersTab, hasNative: boolean): ContainersTab {
  return !hasNative && current === "native" ? "docker" : current;
}

export function splitNativePullReference(reference: string): { image: string; tag: string | null } {
  const separator = reference.lastIndexOf(":");
  if (reference.includes("@") || separator <= reference.lastIndexOf("/")) return { image: reference, tag: null };
  return { image: reference.slice(0, separator), tag: reference.slice(separator + 1) || null };
}

/**
 * Index `netns` routing exit registration strictly for Docker containers.
 * Native containers share neither identity nor netns registration with Docker namesakes.
 */
export function indexDockerExits(
  exits: readonly ContainerExitItem[],
): Map<string, DockerExitLookup> {
  const map = new Map<string, DockerExitLookup>();
  for (const item of exits) {
    if (item.runtime !== "docker" || !item.name) continue;
    map.set(item.name, {
      registered: item.registered,
      target: item.target,
    });
  }
  return map;
}

export function lookupDockerExit(
  exitMap: ReadonlyMap<string, DockerExitLookup>,
  containerName: string | null,
): DockerExitLookup {
  if (!containerName) return { registered: null, target: null };
  return exitMap.get(containerName) ?? { registered: null, target: null };
}

export function summarizeShipyardStage(
  bundle: ContainersBundle | undefined,
  mergedTasks: readonly MergedPullTask[],
  hasNative: boolean,
): ShipyardStageSummary {
  const activePullTasks = mergedTasks.filter((task) => !task.complete && !task.failed).length;
  const totalPullTasks = mergedTasks.length;

  if (!bundle) {
    return {
      dockerState: "unknown",
      dockerRunning: null,
      dockerTotal: null,
      nativeRunning: null,
      nativeTotal: null,
      registeredExits: null,
      activePullTasks,
      totalPullTasks,
    };
  }

  const dockerList = bundle.docker.containers;
  const dockerTotal = dockerList ? dockerList.length : null;
  const dockerRunning = dockerList
    ? dockerList.filter((item) => item.state?.toLowerCase() === "running").length
    : null;

  const nativeList = hasNative ? bundle.native?.containers ?? null : null;
  const nativeTotal = nativeList ? nativeList.length : null;
  const nativeRunning = nativeList
    ? nativeList.filter((item) => item.state === "running").length
    : null;

  // Strictly count Docker-only netns exits; unknown routing snapshot stays null when Docker has containers.
  const dockerExits = bundle.exits.filter((item) => item.runtime === "docker");
  let registeredExits: number | null;
  if (dockerList === null) {
    registeredExits = null;
  } else if (dockerExits.length === 0) {
    registeredExits = 0;
  } else if (dockerExits.every((item) => item.registered === null)) {
    registeredExits = null;
  } else {
    registeredExits = dockerExits.filter((item) => item.registered === true).length;
  }

  return {
    dockerState: bundle.docker.state,
    dockerRunning,
    dockerTotal,
    nativeRunning,
    nativeTotal,
    registeredExits,
    activePullTasks,
    totalPullTasks,
  };
}

export function isDockerContainerRunning(state: string | null): boolean {
  return state?.toLowerCase() === "running";
}

export function filterDockerContainers(
  containers: readonly DockerContainerItem[] | null,
  exitMap: ReadonlyMap<string, DockerExitLookup>,
  options: { query: string; statusFilter: DockerStatusFilter },
): DockerContainerItem[] {
  if (!containers) return [];
  const needle = options.query.trim().toLowerCase();

  return containers
    .filter((item) => {
      const running = isDockerContainerRunning(item.state);
      const exit = lookupDockerExit(exitMap, item.name);
      if (options.statusFilter === "running" && !running) return false;
      if (options.statusFilter === "stopped" && running) return false;
      if (options.statusFilter === "exits" && exit.registered !== true) return false;
      if (!needle) return true;
      const haystack = [item.name, item.image, item.networkMode, item.status, item.id]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    })
    .sort((a, b) => {
      const aRun = isDockerContainerRunning(a.state) ? 1 : 0;
      const bRun = isDockerContainerRunning(b.state) ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      const aExit = lookupDockerExit(exitMap, a.name).registered === true ? 1 : 0;
      const bExit = lookupDockerExit(exitMap, b.name).registered === true ? 1 : 0;
      if (aExit !== bExit) return bExit - aExit;
      return (a.name ?? a.id ?? "").localeCompare(b.name ?? b.id ?? "");
    });
}

export function filterNativeContainers(
  containers: readonly NativeContainerItem[] | null | undefined,
  networkMap: ReadonlyMap<string, NativeNetworkItem>,
  options: { query: string; statusFilter: NativeStatusFilter },
): NativeContainerItem[] {
  if (!containers) return [];
  const needle = options.query.trim().toLowerCase();

  return containers
    .filter((item) => {
      const running = item.state === "running";
      if (options.statusFilter === "running" && !running) return false;
      if (options.statusFilter === "stopped" && running) return false;
      if (!needle) return true;
      const bridge = item.networkId ? networkMap.get(item.networkId) : undefined;
      const haystack = [
        item.name,
        item.image,
        item.networkMode,
        item.ipv4,
        item.mac,
        bridge?.name,
        bridge?.bridge,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    })
    .sort((a, b) => {
      const aRun = a.state === "running" ? 1 : 0;
      const bRun = b.state === "running" ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      return a.name.localeCompare(b.name);
    });
}

function computeLayerProgress(rawLayers: unknown): PullTaskProgress | null {
  if (!rawLayers || typeof rawLayers !== "object" || Array.isArray(rawLayers)) return null;
  const entries = Object.values(rawLayers as Record<string, unknown>).filter(
    (entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"),
  );
  if (entries.length === 0) return null;

  let totalLayers = 0;
  let completedLayers = 0;
  let bytesCurrent = 0;
  let bytesTotal = 0;
  let sawAnyCurrent = false;
  let allLayersHaveTotal = true;

  for (const layer of entries) {
    totalLayers += 1;
    const current = typeof layer.current === "number" && Number.isFinite(layer.current) && layer.current >= 0
      ? layer.current
      : null;
    const total = typeof layer.total === "number" && Number.isFinite(layer.total) && layer.total > 0
      ? layer.total
      : null;

    if (current !== null) {
      sawAnyCurrent = true;
      bytesCurrent += current;
    }
    if (total !== null) {
      bytesTotal += total;
      if (current !== null && current >= total) {
        completedLayers += 1;
      }
    } else {
      allLayersHaveTotal = false;
    }
  }

  const determinate = allLayersHaveTotal && bytesTotal > 0;
  const percent = determinate
    ? Math.max(0, Math.min(100, Math.round((bytesCurrent / bytesTotal) * 100)))
    : null;

  return {
    completedLayers,
    totalLayers,
    bytesCurrent: sawAnyCurrent ? bytesCurrent : null,
    bytesTotal: determinate ? bytesTotal : null,
    percent,
  };
}

function unwrapTaskList(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.data)) return unwrapTaskList(obj.data);
    if (Array.isArray(obj.tasks)) return unwrapTaskList(obj.tasks);
    if (typeof obj.task_id === "string" || typeof obj.id === "string") return [obj];
  }
  return [];
}

function toLayerEntry(raw: Record<string, unknown>) {
  const entry: { current?: number; total?: number } = {};
  if (typeof raw.current === "number" && Number.isFinite(raw.current) && raw.current >= 0) {
    entry.current = raw.current;
  }
  if (typeof raw.total === "number" && Number.isFinite(raw.total) && raw.total > 0) {
    entry.total = raw.total;
  }
  return entry;
}

export function parseDockerTasksWsMessage(
  payload: unknown,
  previous: readonly MergedPullTask[] = [],
): MergedPullTask[] {
  const items = unwrapTaskList(payload);
  const incremental = items.length > 0 && items.every((item) => typeof item.task_id === "string");
  if (incremental) {
    const byKey = new Map(previous.map((task) => [task.key, task]));
    for (const item of items) {
      if (typeof item.task_id !== "string" || typeof item.img_name !== "string") continue;
      const key = `docker:${item.task_id}`;
      const existing = byKey.get(key);
      const layers = { ...(existing?.layers ?? {}) };
      if (typeof item.id === "string" && item.id.length > 0) {
        layers[item.id] = toLayerEntry(item);
      }
      byKey.set(key, {
        key,
        id: item.task_id,
        runtime: "docker",
        image: item.img_name,
        complete: existing?.complete ?? false,
        failed: false,
        digest: null,
        progress: computeLayerProgress(layers),
        layers,
      });
    }
    return [...byKey.values()];
  }

  const parsed: MergedPullTask[] = [];
  for (const item of items) {
    if (typeof item.id !== "string" || typeof item.img_name !== "string") continue;
    parsed.push({
      key: `docker:${item.id}`,
      id: item.id,
      runtime: "docker",
      image: item.img_name,
      complete: Boolean(item.complete),
      failed: false,
      digest: null,
      progress: computeLayerProgress(item.layer_current_info),
    });
  }
  return parsed;
}

export function parseContainerTasksWsMessage(payload: unknown): MergedPullTask[] {
  const items = unwrapTaskList(payload);
  const parsed: MergedPullTask[] = [];
  for (const item of items) {
    if (typeof item.id !== "string" || typeof item.image_name !== "string") continue;
    parsed.push({
      key: `native:${item.id}`,
      id: item.id,
      runtime: "native",
      image: item.image_name,
      complete: Boolean(item.complete),
      failed: typeof item.error === "string" && item.error.length > 0,
      digest: typeof item.digest === "string" && item.digest.length > 0 ? item.digest : null,
      progress: computeLayerProgress(item.layers),
    });
  }
  return parsed;
}

export function mergePullTasks(input: {
  dockerTasks?: readonly DockerTaskItem[] | null;
  nativeTasks?: readonly NativeTaskItem[] | null;
  liveDockerTasks?: readonly MergedPullTask[] | null;
  liveNativeTasks?: readonly MergedPullTask[] | null;
  includeNative: boolean;
}): MergedPullTask[] {
  const map = new Map<string, MergedPullTask>();

  for (const task of input.dockerTasks ?? []) {
    const key = `docker:${task.id}`;
    map.set(key, {
      key,
      id: task.id,
      runtime: "docker",
      image: task.image,
      complete: task.complete,
      failed: false,
      digest: null,
      progress: null,
    });
  }

  if (input.includeNative) {
    for (const task of input.nativeTasks ?? []) {
      const key = `native:${task.id}`;
      map.set(key, {
        key,
        id: task.id,
        runtime: "native",
        image: task.image,
        complete: task.complete,
        failed: task.failed,
        digest: null,
        progress: null,
      });
    }
  }

  for (const live of input.liveDockerTasks ?? []) {
    const existing = map.get(live.key);
    if (existing?.complete && !live.complete) {
      map.set(live.key, {
        ...existing,
        progress: live.progress ?? existing.progress,
      });
    } else {
      map.set(live.key, live);
    }
  }
  if (input.includeNative) {
    for (const live of input.liveNativeTasks ?? []) {
      map.set(live.key, live);
    }
  }

  const rank = (task: MergedPullTask) => (!task.complete && !task.failed ? 0 : task.failed ? 1 : 2);
  return [...map.values()].sort(
    (a, b) => rank(a) - rank(b) || a.runtime.localeCompare(b.runtime) || a.image.localeCompare(b.image),
  );
}

export function summarizeLogTailPage(
  result: NativeLogsResult,
  tailBytes: number,
): LogTailSummary {
  const pages = Math.max(0, result.pages);
  const page = pages === 0 ? 0 : Math.max(1, Math.min(pages, result.page));
  return {
    isEmpty: result.lines.length === 0,
    page,
    pages,
    lineCount: result.lines.length,
    canGoOlder: pages > 0 && page < pages,
    canGoNewer: pages > 0 && page > 1,
    atLimit: result.atLimit,
    tailBytes,
  };
}

// Strip ANSI CSI / OSC escape sequences so Web PTY output renders crisply in a lightweight monospace viewport.
// eslint-disable-next-line no-control-regex
const ANSI_OSC_RE = /\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g;
// eslint-disable-next-line no-control-regex
const ANSI_CSI_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
// eslint-disable-next-line no-control-regex
const ANSI_SINGLE_RE = /\x1B[@-Z\\-_]/g;

export function stripAnsiSequences(raw: string): string {
  return raw
    .replace(ANSI_OSC_RE, "")
    .replace(ANSI_CSI_RE, "")
    .replace(ANSI_SINGLE_RE, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

export function appendTerminalOutput(
  previous: string,
  chunk: string,
  maxLines = 400,
): string {
  const clean = stripAnsiSequences(chunk);
  if (!clean) return previous;
  const combined = previous + clean;
  const lines = combined.split("\n");
  if (lines.length <= maxLines) return combined;
  return lines.slice(lines.length - maxLines).join("\n");
}

export function compactImageDigest(id: string): string {
  const trimmed = id.trim();
  if (trimmed.startsWith("sha256:")) {
    return trimmed.slice(0, 19);
  }
  return trimmed.length > 16 ? trimmed.slice(0, 16) : trimmed;
}

export function parseKeyValueRows(rows: readonly KeyValueDraftRow[]): { key: string; value: string }[] {
  return rows
    .map((row) => ({ key: row.key.trim(), value: row.value.trim() }))
    .filter((row) => row.key.length > 0);
}

export function parseNativeEnvLines(text: string): {
  env: Record<string, string>;
  invalidLines: string[];
} {
  const entries: [string, string][] = [];
  const invalidLines: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimStart();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) {
      invalidLines.push(line);
      continue;
    }
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1);
    if (!key) {
      invalidLines.push(line);
      continue;
    }
    entries.push([key, val]);
  }
  return { env: Object.fromEntries(entries), invalidLines };
}

export function formatNativeEnvLines(env: Record<string, string> | undefined): string {
  if (!env) return "";
  return Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}

export function formatNativeArgv(argv: readonly string[] | null | undefined): string {
  return argv == null ? "" : JSON.stringify(argv);
}

export function parseNativeArgv(text: string): string[] | null {
  if (!text.trim()) return [];
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
  } catch {
    return null;
  }
}

export function buildDockerRestartSpec(
  restart: string,
  retries: string,
): Pick<DockerCmdSpec, "restart" | "restart_max_retries"> {
  if (restart === "none") return {};
  const trimmedRetries = retries.trim();
  if (restart === "on-failure" && /^\d+$/.test(trimmedRetries)) {
    return {
      restart: "on-failure:<max-retries>",
      restart_max_retries: Number(trimmedRetries),
    };
  }
  return { restart };
}

export function buildDockerRawSpec(input: {
  image: string;
  networkMode: string;
  extraJson: string;
}): { ok: true; body: Record<string, unknown> } | { ok: false; code: "image" | "json" } {
  const image = input.image.trim();
  if (!image) return { ok: false, code: "image" };

  let extra: Record<string, unknown> = {};
  const trimmedExtra = input.extraJson.trim();
  if (trimmedExtra) {
    try {
      const parsed: unknown = JSON.parse(trimmedExtra);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, code: "json" };
      }
      extra = parsed as Record<string, unknown>;
    } catch {
      return { ok: false, code: "json" };
    }
  }

  const hostConfigRaw = extra.HostConfig;
  const hostConfig: Record<string, unknown> =
    hostConfigRaw && typeof hostConfigRaw === "object" && !Array.isArray(hostConfigRaw)
      ? { ...(hostConfigRaw as Record<string, unknown>) }
      : {};
  const mode = input.networkMode.trim();
  if (mode) {
    hostConfig.NetworkMode = mode;
  }

  const body: Record<string, unknown> = {
    ...extra,
    Image: image,
  };
  if (Object.keys(hostConfig).length > 0) {
    body.HostConfig = hostConfig;
  }
  return { ok: true, body };
}

export function formatCreatedTimestamp(epochSeconds: number | null, locale: string): string | null {
  if (!epochSeconds || !Number.isFinite(epochSeconds) || epochSeconds <= 0) return null;
  const ms = epochSeconds > 10_000_000_000 ? epochSeconds : epochSeconds * 1000;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return null;
  }
}
