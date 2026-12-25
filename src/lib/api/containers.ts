import {
  createContainer, createContainerNetwork, deleteContainer, deleteContainerNetwork, getContainer, getContainerLogs,
  getContainerNetwork, listContainerNetworks, listContainers, restartContainer, startNativeContainer as startNative,
  stopNativeContainer as stopNative, updateContainer, updateContainerNetwork,
} from "@landscape-router/types/api/container/container.ts";
import {
  listContainerImages, listContainerImageTasks, pullContainerImage, removeContainerImage,
} from "@landscape-router/types/api/container-images/container-images.ts";
import {
  getAllContainers, getDockerStatus, removeContainer, runCmdContainer, runContainer, startContainer,
  startDockerStatus, stopContainer, stopDockerStatus,
} from "@landscape-router/types/api/docker/docker.ts";
import {
  deleteDockerImage, getAllDockerImages, getDockerPullTasks, pullDockerImage,
} from "@landscape-router/types/api/docker-images/docker-images.ts";
import { getAllDockerNetworks } from "@landscape-router/types/api/docker-networks/docker-networks.ts";
import { getRoutingStatus } from "@landscape-router/types/api/route/route.ts";
import type { Container, ContainerNetwork, DockerCmd } from "@landscape-router/types/api/schemas/index.ts";
import {
  containerExits, type LogPage, logTailBytes, mapDocker, mapNative, pageContainerLogs,
  prepareContainerNetwork, prepareNativeContainer,
} from "../domain/containers.ts";
import type { ConfigEdit } from "../domain/policy.ts";
import { invalidationKeys } from "../query-keys.ts";
import { capabilityReading, optionalReading, pathSegment } from "./client.ts";
import { executeOptimisticWrite, saveConfig } from "./concurrency.ts";
import { createManagedWebSocket, type LandscapeWsEndpoint, type ManagedOptions } from "./ws.ts";

const keys = invalidationKeys.containers;
const write = <T>(request: () => Promise<T>) => executeOptimisticWrite(request, keys);

async function fetchNative(signal?: AbortSignal) {
  const options = { signal };
  const [details, images, networks, tasks] = await Promise.all([
    capabilityReading(listContainers(options), signal), capabilityReading(listContainerImages(options), signal),
    capabilityReading(listContainerNetworks(options), signal), capabilityReading(listContainerImageTasks(options), signal),
  ]);
  return details && mapNative(details, images, networks, tasks);
}

export async function fetchContainersBundle(signal?: AbortSignal, { includeNative = false } = {}) {
  const options = { signal };
  // The Docker event service can report its state even when the daemon is unavailable.
  const [status, containers, images, networks, tasks, native, routes] = await Promise.all([
    getDockerStatus(options), optionalReading(getAllContainers(options), signal),
    optionalReading(getAllDockerImages(options), signal), optionalReading(getAllDockerNetworks(options), signal),
    optionalReading(getDockerPullTasks(options), signal), includeNative ? fetchNative(signal) : null,
    optionalReading(getRoutingStatus(options), signal),
  ]);
  signal?.throwIfAborted();
  const docker = mapDocker(status, containers, images, networks, tasks);
  return { docker, native, exits: containerExits(docker, native, routes) };
}

export const startDockerService = () => write(() => startDockerStatus());
export const stopDockerService = () => write(() => stopDockerStatus());
export const startDockerContainer = (name: string) => write(() => startContainer(pathSegment(name)));
export const stopDockerContainer = (name: string) => write(() => stopContainer(pathSegment(name)));
export const removeDockerContainer = (name: string) => write(() => removeContainer(pathSegment(name)));
export const runDockerContainer = (name: string, config: Record<string, unknown>) =>
  write(() => runContainer(pathSegment(name), config));
export const runDockerCommand = (command: DockerCmd) => write(() => runCmdContainer(command));
// v0.29.2 only reads image_name and splits at the first colon. It cannot parse registry ports.
export const pullDockerReference = (reference: string) => write(() => pullDockerImage({ image_name: reference, tag: null }));
export const removeDockerImage = (id: string) => write(() => deleteDockerImage(pathSegment(id)));

export const fetchNativeContainer = (id: string, signal?: AbortSignal) => getContainer(pathSegment(id), { signal });
export const saveNativeContainer = (...edit: ConfigEdit<Container>) =>
  saveConfig(prepareNativeContainer(...edit), createContainer, updateContainer, keys);
export const deleteNativeContainer = (id: string, force = false) => write(() => deleteContainer(pathSegment(id), { force }));
export const startNativeContainer = (id: string) => write(() => startNative(pathSegment(id)));
export const stopNativeContainer = (id: string) => write(() => stopNative(pathSegment(id)));
export const restartNativeContainer = (id: string) => write(() => restartContainer(pathSegment(id)));
export async function fetchNativeLogs(id: string, page: LogPage = {}, signal?: AbortSignal) {
  const { logs } = await getContainerLogs(pathSegment(id), { tail_bytes: logTailBytes(page.tailBytes) }, { signal });
  return pageContainerLogs(logs, page);
}

export const fetchNativeNetwork = (id: string, signal?: AbortSignal) => getContainerNetwork(pathSegment(id), { signal });
export const saveNativeNetwork = (...edit: ConfigEdit<ContainerNetwork>) =>
  saveConfig(prepareContainerNetwork(...edit), createContainerNetwork, updateContainerNetwork, keys);
export const deleteNativeNetwork = (id: string) => write(() => deleteContainerNetwork(pathSegment(id)));
export const pullNativeImage = (image: string, tag: string | null = null) =>
  write(() => pullContainerImage({ image_name: image, tag }));
export const removeNativeImage = (id: string) => write(() => removeContainerImage(pathSegment(id)));

export const connectDockerTasks = (options?: ManagedOptions) => createManagedWebSocket({ kind: "docker-tasks" }, options);
export const connectContainerTasks = (options?: ManagedOptions) => createManagedWebSocket({ kind: "container-tasks" }, options);
export const connectWebPty = (
  dimensions: Omit<Extract<LandscapeWsEndpoint, { kind: "pty" }>, "kind"> = {}, options?: ManagedOptions,
) => createManagedWebSocket({ ...dimensions, kind: "pty" }, options);
