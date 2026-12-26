import type {
  Container, ContainerDetail, ContainerImageSummary, ContainerImageTask, ContainerNetwork,
  LandscapeDockerNetwork, PullImgTask, RouteStatusView, ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import { z } from "zod";
import { type ConfigEdit, prepareConfig } from "./policy.ts";
import { serviceState } from "./telemetry.ts";

// Bollard's two raw JSON lists have no generated item type. Parse only display fields.
const dockerContainers = z.array(z.object({
  Id: z.string().nullish(), Names: z.array(z.string()).nullish(), Image: z.string().nullish(),
  State: z.string().nullish(), Status: z.string().nullish(), Created: z.number().nullish(),
  HostConfig: z.object({ NetworkMode: z.string().nullish() }).nullish(),
}));
const dockerImages = z.array(z.object({
  Id: z.string(), RepoTags: z.array(z.string()).nullish(), RepoDigests: z.array(z.string()).nullish(),
  Size: z.number().nullish(), Created: z.number().nullish(), Containers: z.number().nullish(),
}));

export function mapDocker(
  status: ServiceStatus, containers: unknown, images: unknown,
  networks: LandscapeDockerNetwork[] | null, tasks: PullImgTask[] | null,
) {
  return {
    state: serviceState(true, status), status: status.t,
    containers: containers == null ? null : dockerContainers.parse(containers).map((item) => ({
      id: item.Id ?? null, name: item.Names?.[0]?.replace(/^\//, "") || null, image: item.Image ?? null,
      state: item.State ?? null, status: item.Status ?? null, createdSeconds: item.Created ?? null,
      networkMode: item.HostConfig?.NetworkMode ?? null,
    })),
    images: images == null ? null : dockerImages.parse(images).map((image) => ({
      id: image.Id, tags: image.RepoTags ?? [], digests: image.RepoDigests ?? [], bytes: image.Size ?? null,
      createdSeconds: image.Created ?? null, containers: image.Containers === -1 ? null : image.Containers ?? null,
    })),
    networks: networks?.map(({ id, name, iface_name, driver, ip_info, containers }) => ({
      id, name, iface: iface_name, driver: driver ?? null, gateway: ip_info?.gateway ?? null,
      subnet: ip_info ? [ip_info.subnet_ip, ip_info.prefix].join("/") : null,
      members: Object.values(containers).map((member) => member.name),
    })) ?? null,
    tasks: tasks?.map(({ id, img_name, complete }) => ({ id, image: img_name, complete })) ?? null,
  };
}

export function mapNative(
  details: ContainerDetail[], images: ContainerImageSummary[] | null,
  networks: ContainerNetwork[] | null, tasks: ContainerImageTask[] | null,
) {
  return {
    containers: details.map(({ container, runtime }) => ({
      id: container.id, name: container.config.name, image: container.config.image, enabled: container.enable ?? true,
      state: runtime.status, pid: runtime.pid ?? null, networkMode: container.network_mode ?? "none",
      networkId: container.network_id ?? null, ipv4: container.ipv4 ?? null, mac: container.mac ?? null,
    })),
    images: images?.map(({ id, references }) => ({ id, references: references ?? [] })) ?? null,
    networks: networks?.map(({ id, name, enable, bridge_name, gateway, prefix }) =>
      ({ id, name, enabled: enable ?? true, bridge: bridge_name, gateway, prefix })) ?? null,
    tasks: tasks?.map(({ id, image_name, complete, error }) => ({ id, image: image_name, complete, failed: !!error })) ?? null,
  };
}

// Netns is keyed by Docker name alone. A native namesake cannot inherit its registration.
export function containerExits(
  docker: ReturnType<typeof mapDocker>, native: ReturnType<typeof mapNative> | null, routes: RouteStatusView | null,
) {
  const registered = new Set(routes && [...routes.ipv4_wan, ...routes.ipv6_wan]
    .flatMap(({ owner }) => "Netns" in owner ? [owner.Netns] : []));
  return [
    ...(docker.containers ?? []).map((item) => ({ ...item, runtime: "docker" as const })),
    ...(native?.containers ?? []).map((item) => ({ ...item, runtime: "native" as const })),
  ].flatMap(({ runtime, id, name, state }) => name ? [{
    runtime, id, name, running: state == null ? null : state === "running",
    target: runtime === "docker" ? { t: "netns" as const, container_name: name } : null,
    registered: runtime === "native" ? false : routes ? registered.has(name) : null,
  }] : []);
}

const containerSchema = z.object({
  config: z.object({
    name: z.string().max(64).regex(/^[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?$/i),
    image: z.string().trim().min(1), entrypoint: z.array(z.string().min(1)).min(1).nullish(),
  }),
  network_mode: z.enum(["none", "veth", "bridge"]).optional(),
  ipv4: z.ipv4().nullish(), host_ipv4: z.ipv4().nullish(),
});

export function prepareNativeContainer(...edit: ConfigEdit<Container>) {
  const prepared = prepareConfig(edit, containerSchema, ({ network_mode: mode, network_id, ipv4, host_ipv4, mac }) => {
    if ((mode === "bridge") !== !!network_id) return ["network_id"];
    if (mode === "bridge" && host_ipv4) return ["host_ipv4"];
    if (mode === "veth" && ipv4 && ipv4 === host_ipv4) return ["host_ipv4"];
    if ((!mode || mode === "none") && (ipv4 || host_ipv4 || mac)) return ["network_mode"];
    return [];
  });
  // The editor submits a complete environment. Merging maps would restore deleted variables.
  const env = edit[1].config?.env ?? edit[0]?.config.env;
  if (prepared.kind !== "validation" && env !== undefined) {
    prepared.data.config.env = Object.fromEntries(
      Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
    );
  }
  return prepared;
}

export const prepareContainerNetwork = (...edit: ConfigEdit<ContainerNetwork>) => prepareConfig(edit, z.object({
  name: z.string().trim().min(1), bridge_name: z.string().regex(/^br-ld[a-zA-Z0-9_.-]{1,10}$/),
  gateway: z.ipv4(), prefix: z.int().min(1).max(32),
}));

export interface LogPage { tailBytes?: number; page?: number; pageSize?: number }

export function logTailBytes(bytes?: number) {
  return bytes == null || !Number.isFinite(bytes) ? 256 * 1024 : Math.min(2 * 1024 * 1024, Math.max(0, Math.trunc(bytes)));
}

// Page 1 is the newest part of this tail, in chronological order. No server cursor exists.
export function pageContainerLogs(logs: string, { page, pageSize, tailBytes }: LogPage = {}) {
  const limit = logTailBytes(tailBytes);
  const bytes = new TextEncoder().encode(logs);
  const tail = bytes.length > limit ? new TextDecoder().decode(bytes.subarray(bytes.length - limit)) : logs;
  const lines = tail ? tail.replace(/\r?\n$/, "").split(/\r?\n/) : [];
  const size = pageSize && Number.isFinite(pageSize) ? Math.max(1, Math.trunc(pageSize)) : 100;
  const pages = Math.ceil(lines.length / size);
  const current = Math.max(1, Math.min(pages, Math.trunc(page || 1)));
  const end = lines.length - (current - 1) * size;
  return { lines: lines.slice(Math.max(0, end - size), end), page: current, pages, atLimit: bytes.length >= limit };
}
