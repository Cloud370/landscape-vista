import { delay, http, HttpResponse } from "msw";
import type {
  Container,
  ContainerDetail,
  ContainerImagePullReq,
  ContainerImageSummary,
  ContainerImageTask,
  ContainerNetwork,
  DockerCmd,
  LandscapeDockerNetwork,
  PullImageReq,
  PullImgTask,
  RouteStatusView,
  ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";

interface MockDockerContainer {
  Id: string;
  Names: string[];
  Image: string;
  State: string;
  Status: string;
  Created: number;
  HostConfig: { NetworkMode: string };
}

interface MockDockerImage {
  Id: string;
  RepoTags: string[];
  RepoDigests: string[];
  Size: number;
  Created: number;
  Containers: number;
}

interface SimulatedPullTask<T> {
  task: T;
  pollsRemaining: number;
}

const nowSecs = () => Math.floor(Date.now() / 1000);
const nowMs = () => Date.now();

function makeHex(length: number): string {
  let out = "";
  while (out.length < length) {
    out += Math.random().toString(16).slice(2);
  }
  return out.slice(0, length);
}

// Synthetic RFC 5737 / RFC 3849 / RFC 2606 seed state (zero private IPs, domains, or tokens).
let dockerServiceStatus: ServiceStatus = { t: "running" };

let dockerContainers: MockDockerContainer[] = [
  {
    Id: "d0c1a1f489ab31c074a29b8e1100a001",
    Names: ["/edge-proxy"],
    Image: "registry.example/edge-proxy:2.4",
    State: "running",
    Status: "Up 6 days (healthy)",
    Created: nowSecs() - 6 * 86_400,
    HostConfig: { NetworkMode: "br-egress" },
  },
  {
    Id: "d0c1a1f489ab31c074a29b8e1100a002",
    Names: ["/relay-hk"],
    Image: "registry.example/tunnel-relay:1.12",
    State: "running",
    Status: "Up 3 days",
    Created: nowSecs() - 3 * 86_400,
    HostConfig: { NetworkMode: "br-egress" },
  },
  {
    Id: "d0c1a1f489ab31c074a29b8e1100a003",
    Names: ["/metrics-collector"],
    Image: "registry.example/metrics-agent:0.9",
    State: "exited",
    Status: "Exited (0) 5 hours ago",
    Created: nowSecs() - 12 * 86_400,
    HostConfig: { NetworkMode: "bridge" },
  },
];

let dockerImages: MockDockerImage[] = [
  {
    Id: "sha256:9f2c8b01a4e570118b73f9e0c1a2d34488112233445566778899aabbccddeeff",
    RepoTags: ["registry.example/edge-proxy:2.4"],
    RepoDigests: ["registry.example/edge-proxy@sha256:9f2c8b01a4e57011"],
    Size: 74_448_896,
    Created: nowSecs() - 14 * 86_400,
    Containers: 1,
  },
  {
    Id: "sha256:41b72e90f8c31a22650a9b3c4d5e6f70112233445566778899aabbccddeeff01",
    RepoTags: ["registry.example/tunnel-relay:1.12"],
    RepoDigests: ["registry.example/tunnel-relay@sha256:41b72e90f8c31a22"],
    Size: 48_234_496,
    Created: nowSecs() - 20 * 86_400,
    // Intentionally -1 to exercise honest null -> "Not reported" rendering.
    Containers: -1,
  },
  {
    Id: "sha256:73a90c14d2e8b55190ab12cd34ef5678901234567890abcdef1234567890abcd",
    RepoTags: ["registry.example/metrics-agent:0.9"],
    RepoDigests: ["registry.example/metrics-agent@sha256:73a90c14d2e8b551"],
    Size: 29_360_128,
    Created: nowSecs() - 32 * 86_400,
    Containers: 0,
  },
];

const dockerNetworks: LandscapeDockerNetwork[] = [
  {
    id: "dnw-egress-01",
    name: "br-egress",
    iface_name: "br-e910a2",
    driver: "bridge",
    ip_info: { subnet_ip: "198.51.100.0", prefix: 24, gateway: "198.51.100.1" },
    containers: {
      d0c1a1f489ab31c074a29b8e1100a001: { name: "edge-proxy", mac: "02:42:c6:33:64:0a" },
      d0c1a1f489ab31c074a29b8e1100a002: { name: "relay-hk", mac: "02:42:c6:33:64:0b" },
    },
    options: {},
  },
  {
    id: "dnw-default-00",
    name: "bridge",
    iface_name: "docker0",
    driver: "bridge",
    ip_info: { subnet_ip: "203.0.113.0", prefix: 24, gateway: "203.0.113.1" },
    containers: {
      d0c1a1f489ab31c074a29b8e1100a003: { name: "metrics-collector", mac: "02:42:cb:00:71:12" },
    },
    options: {},
  },
];

let nativeNetworks: ContainerNetwork[] = [
  {
    id: "nnw-apps-01",
    name: "lan-services",
    bridge_name: "br-ldapps",
    gateway: "192.0.2.1",
    prefix: 24,
    enable: true,
    remark: "Bridge for local router utility containers",
    update_at: 1_760_100_001_000,
  },
  {
    id: "nnw-lab-02",
    name: "isolated-lab",
    bridge_name: "br-ldlab01",
    gateway: "198.51.100.129",
    prefix: 25,
    enable: true,
    remark: "Sandbox bridge for internal testing",
    update_at: 1_760_100_002_000,
  },
];

// Intentionally includes a native namesake `edge-proxy` to verify Docker-only netns exit isolation.
let nativeContainers: ContainerDetail[] = [
  {
    container: {
      id: "nc-edge-namesake",
      enable: true,
      network_mode: "bridge",
      network_id: "nnw-apps-01",
      ipv4: "192.0.2.20",
      mac: "02:42:c0:00:02:14",
      remark: "Local native workload sharing a name with Docker edge-proxy",
      update_at: 1_760_200_001_000,
      config: {
        name: "edge-proxy",
        image: "registry.example/dns-relay:1.8",
        entrypoint: ["/usr/bin/dns-relay"],
        args: ["--listen", "0.0.0.0:8053"],
        env: { LOG_LEVEL: "info", TZ: "UTC" },
        restart: "always",
        security: { no_new_privileges: true, readonly_rootfs: true, run_as_root: false },
      },
    },
    runtime: {
      status: "running",
      pid: 4821,
      created: "2026-12-20T09:15:00Z",
    },
  },
  {
    container: {
      id: "nc-telemetry-sink",
      enable: true,
      network_mode: "veth",
      ipv4: "192.0.2.42",
      host_ipv4: "192.0.2.41",
      mac: "02:42:c0:00:02:2a",
      remark: "Point-to-point syslog collector",
      update_at: 1_760_200_002_000,
      config: {
        name: "syslog-sink",
        image: "registry.example/log-forwarder:1.2",
        args: ["--format", "json"],
        env: { RETENTION_HOURS: "24" },
        restart: "on_failure",
        security: { no_new_privileges: true, readonly_rootfs: false, run_as_root: false },
      },
    },
    runtime: {
      status: "running",
      pid: 5109,
      created: "2026-12-22T14:30:00Z",
    },
  },
  {
    container: {
      id: "nc-backup-job",
      enable: false,
      network_mode: "none",
      remark: "Offline verification worker",
      update_at: 1_760_200_003_000,
      config: {
        name: "archive-check",
        image: "registry.example/archive-tool:0.4",
        restart: "no",
      },
    },
    runtime: {
      status: "stopped",
      created: "2026-12-18T06:00:00Z",
    },
  },
];

let nativeImages: ContainerImageSummary[] = [
  {
    id: "sha256:aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff00112233",
    references: ["registry.example/dns-relay:1.8", "registry.example/dns-relay:latest"],
  },
  {
    id: "sha256:bb22cc33dd44ee55ff6677889900aabbccddeeff11223344556677889900aabb",
    references: ["registry.example/log-forwarder:1.2"],
  },
  {
    id: "sha256:cc33dd44ee55ff6677889900aabbccddeeff0011223344556677889900112233",
    references: ["registry.example/archive-tool:0.4"],
  },
];

const dockerPullTasks = new Map<string, SimulatedPullTask<PullImgTask>>();
const nativePullTasks = new Map<string, SimulatedPullTask<ContainerImageTask>>();

function buildSyntheticContainerLogs(name: string, totalLines = 240): string {
  const lines: string[] = [];
  const baseEpoch = Date.now() - totalLines * 15_000;
  const levels = ["INFO", "INFO", "INFO", "DEBUG", "WARN"];
  const messages = [
    "accepted upstream health probe from 192.0.2.1",
    "reloaded route table cache entries=128 latency=1.4ms",
    "flushed ring buffer batch=64 dropped=0",
    "verified listener socket state=ready workers=2",
    "upstream keepalive rotated peer=198.51.100.10",
  ];
  for (let i = 0; i < totalLines; i += 1) {
    const ts = new Date(baseEpoch + i * 15_000).toISOString();
    const level = levels[i % levels.length]!;
    const msg = messages[i % messages.length]!;
    lines.push(`${ts} [${level}] ${name} seq=${String(i + 1).padStart(4, "0")} ${msg}`);
  }
  return `${lines.join("\n")}\n`;
}

function advanceDockerTasks(): PullImgTask[] {
  const list: PullImgTask[] = [];
  for (const [, entry] of dockerPullTasks.entries()) {
    if (!entry.task.complete) {
      entry.pollsRemaining -= 1;
      if (entry.pollsRemaining <= 0) {
        entry.task.complete = true;
        entry.task.layer_current_info = {
          layer0: { id: "layer0", current: 18_874_368, total: 18_874_368 },
          layer1: { id: "layer1", current: 12_582_912, total: 12_582_912 },
        };
        if (!dockerImages.some((img) => img.RepoTags.includes(entry.task.img_name))) {
          dockerImages = [
            {
              Id: `sha256:${makeHex(64)}`,
              RepoTags: [entry.task.img_name],
              RepoDigests: [`${entry.task.img_name.split(":")[0]}@sha256:${makeHex(16)}`],
              Size: 31_457_280,
              Created: nowSecs(),
              Containers: 0,
            },
            ...dockerImages,
          ];
        }
      } else {
        entry.task.layer_current_info = {
          layer0: { id: "layer0", current: 18_874_368, total: 18_874_368 },
          layer1: { id: "layer1", current: 7_340_032, total: 12_582_912 },
        };
      }
    }
    list.push(structuredClone(entry.task));
  }
  return list;
}

function advanceNativeTasks(): ContainerImageTask[] {
  const list: ContainerImageTask[] = [];
  for (const [, entry] of nativePullTasks.entries()) {
    if (!entry.task.complete) {
      entry.pollsRemaining -= 1;
      if (entry.pollsRemaining <= 0) {
        entry.task.complete = true;
        const digest = `sha256:${makeHex(64)}`;
        entry.task.digest = digest;
        entry.task.layers = {
          blob0: { id: "blob0", current: 10_485_760, total: 10_485_760 },
        };
        if (!nativeImages.some((img) => img.references?.includes(entry.task.image_name))) {
          nativeImages = [{ id: digest, references: [entry.task.image_name] }, ...nativeImages];
        }
      } else {
        entry.task.layers = {
          blob0: { id: "blob0", current: 5_242_880, total: 10_485_760 },
        };
      }
    }
    list.push(structuredClone(entry.task));
  }
  return list;
}

function buildRoutingStatus(): RouteStatusView {
  const dockerRegistered = new Set(["edge-proxy", "relay-hk"]);
  const ipv4Wan: RouteStatusView["ipv4_wan"] = [
    {
      owner: { Link: "wan-primary-uuid" },
      info: {
        default_route: true,
        gateway_ip: "203.0.113.1",
        iface_ip: "203.0.113.24",
        iface_name: "pppoe-wan0",
        ifindex: 5,
        is_docker: false,
        weight: 100,
      },
    },
  ];

  if (dockerServiceStatus.t === "running") {
    for (const container of dockerContainers) {
      const name = container.Names[0]?.replace(/^\//, "");
      if (name && dockerRegistered.has(name) && container.State === "running") {
        ipv4Wan.push({
          owner: { Netns: name },
          info: {
            default_route: false,
            gateway_ip: "198.51.100.1",
            iface_ip: "198.51.100.10",
            iface_name: `veth-${name}`,
            ifindex: 21,
            is_docker: true,
            weight: 10,
          },
        });
      }
    }
  }

  return {
    ipv4_lan: [],
    ipv4_wan: ipv4Wan,
    ipv6_lan: [],
    ipv6_wan: [],
  };
}

function dockerUnavailableResponse() {
  return HttpResponse.json(
    { error_id: "docker.service_stopped", message: "Docker service is stopped" },
    { status: 503 },
  );
}

export const servicesContainersMockHandlers = [
  // ---- Routing Status (supplies registered Docker Netns exits) ----
  http.get("/api/v1/services/routing/status", async () => {
    await delay(50);
    return HttpResponse.json({ data: buildRoutingStatus() });
  }),

  // ---- Docker Service & Containers ----
  http.get("/api/v1/docker/service", async () => {
    await delay(50);
    return HttpResponse.json({ data: structuredClone(dockerServiceStatus) });
  }),

  http.post("/api/v1/docker/service", async () => {
    await delay(140);
    dockerServiceStatus = { t: "running" };
    return HttpResponse.json({ data: structuredClone(dockerServiceStatus) });
  }),

  http.delete("/api/v1/docker/service", async () => {
    await delay(140);
    dockerServiceStatus = { t: "stop" };
    return HttpResponse.json({ data: structuredClone(dockerServiceStatus) });
  }),

  http.get("/api/v1/docker/containers", async () => {
    await delay(60);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    return HttpResponse.json({ data: structuredClone(dockerContainers) });
  }),

  http.post("/api/v1/docker/containers/start/:name", async ({ params }) => {
    await delay(120);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    const name = decodeURIComponent(String(params.name));
    const target = dockerContainers.find((c) => c.Names[0] === `/${name}`);
    if (!target) {
      return HttpResponse.json({ error_id: "docker.not_found", message: "Container not found" }, { status: 404 });
    }
    target.State = "running";
    target.Status = "Up Less than a minute";
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/docker/containers/stop/:name", async ({ params }) => {
    await delay(120);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    const name = decodeURIComponent(String(params.name));
    const target = dockerContainers.find((c) => c.Names[0] === `/${name}`);
    if (!target) {
      return HttpResponse.json({ error_id: "docker.not_found", message: "Container not found" }, { status: 404 });
    }
    target.State = "exited";
    target.Status = "Exited (0) just now";
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/docker/containers/remove/:name", async ({ params }) => {
    await delay(120);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    const name = decodeURIComponent(String(params.name));
    const before = dockerContainers.length;
    dockerContainers = dockerContainers.filter((c) => c.Names[0] !== `/${name}`);
    if (dockerContainers.length === before) {
      return HttpResponse.json({ error_id: "docker.not_found", message: "Container not found" }, { status: 404 });
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/docker/containers/run_cmd", async ({ request }) => {
    await delay(150);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    const body = (await request.json()) as DockerCmd;
    const rawName = body.container_name?.trim() || `app-${makeHex(6)}`;
    if (dockerContainers.some((c) => c.Names[0] === `/${rawName}`)) {
      return HttpResponse.json(
        { error_id: "docker.name_conflict", message: `Container "${rawName}" already exists` },
        { status: 409 },
      );
    }
    dockerContainers = [
      {
        Id: makeHex(32),
        Names: [`/${rawName}`],
        Image: body.image_name.trim(),
        State: "running",
        Status: "Up Less than a minute",
        Created: nowSecs(),
        HostConfig: { NetworkMode: "bridge" },
      },
      ...dockerContainers,
    ];
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/docker/containers/run/:name", async ({ params, request }) => {
    await delay(150);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    const name = decodeURIComponent(String(params.name));
    const body = (await request.json()) as { Image?: string; HostConfig?: { NetworkMode?: string } };
    if (dockerContainers.some((c) => c.Names[0] === `/${name}`)) {
      return HttpResponse.json(
        { error_id: "docker.name_conflict", message: `Container "${name}" already exists` },
        { status: 409 },
      );
    }
    dockerContainers = [
      {
        Id: makeHex(32),
        Names: [`/${name}`],
        Image: body.Image?.trim() || "registry.example/app:latest",
        State: "running",
        Status: "Up Less than a minute",
        Created: nowSecs(),
        HostConfig: { NetworkMode: body.HostConfig?.NetworkMode?.trim() || "bridge" },
      },
      ...dockerContainers,
    ];
    return HttpResponse.json({ data: null });
  }),

  // ---- Docker Images & Networks ----
  http.get("/api/v1/docker/images", async () => {
    await delay(60);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    return HttpResponse.json({ data: structuredClone(dockerImages) });
  }),

  http.get("/api/v1/docker/images/tasks", async () => {
    await delay(50);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    return HttpResponse.json({ data: advanceDockerTasks() });
  }),

  http.post("/api/v1/docker/images/pull", async ({ request }) => {
    await delay(110);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    const body = (await request.json()) as PullImageReq;
    const ref = body.image_name.includes(":") ? body.image_name : `${body.image_name}:${body.tag || "latest"}`;
    const id = `dpull-${makeHex(6)}`;
    dockerPullTasks.set(id, {
      pollsRemaining: 2,
      task: {
        id,
        img_name: ref,
        complete: false,
        layer_current_info: {
          layer0: { id: "layer0", current: 4_194_304, total: 18_874_368 },
          layer1: { id: "layer1", current: 0, total: 12_582_912 },
        },
      },
    });
    return HttpResponse.json({ data: null });
  }),

  http.delete("/api/v1/docker/images/:id", async ({ params }) => {
    await delay(110);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    const id = decodeURIComponent(String(params.id));
    const before = dockerImages.length;
    dockerImages = dockerImages.filter((img) => img.Id !== id);
    if (dockerImages.length === before) {
      return HttpResponse.json({ error_id: "docker.image_not_found", message: "Image not found" }, { status: 404 });
    }
    return HttpResponse.json({ data: null });
  }),

  http.get("/api/v1/docker/networks", async () => {
    await delay(55);
    if (dockerServiceStatus.t !== "running") return dockerUnavailableResponse();
    return HttpResponse.json({ data: structuredClone(dockerNetworks) });
  }),

  // ---- Native Containers ----
  http.get("/api/v1/container/containers", async () => {
    await delay(60);
    return HttpResponse.json({ data: structuredClone(nativeContainers) });
  }),

  http.post("/api/v1/container/containers", async ({ request }) => {
    await delay(130);
    const body = (await request.json()) as Container;
    if (nativeContainers.some((c) => c.container.config.name === body.config.name)) {
      return HttpResponse.json(
        { error_id: "container.duplicate_name", message: `Native container "${body.config.name}" already exists` },
        { status: 409 },
      );
    }
    const created: Container = {
      ...structuredClone(body),
      id: `nc-${makeHex(8)}`,
      update_at: nowMs(),
    };
    nativeContainers = [
      {
        container: created,
        runtime: { status: "stopped", created: new Date().toISOString() },
      },
      ...nativeContainers,
    ];
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.get("/api/v1/container/containers/:id/logs", async ({ params, request }) => {
    await delay(80);
    const id = decodeURIComponent(String(params.id));
    const detail = nativeContainers.find((c) => c.container.id === id);
    if (!detail) {
      return HttpResponse.json({ error_id: "container.not_found", message: "Container not found" }, { status: 404 });
    }
    const rawTail = Number(new URL(request.url).searchParams.get("tail_bytes"));
    const limit = Number.isFinite(rawTail) && rawTail >= 0 ? Math.min(2 * 1024 * 1024, Math.trunc(rawTail)) : 256 * 1024;
    const full = detail.container.config.name === "archive-check"
      ? ""
      : buildSyntheticContainerLogs(
          detail.container.config.name,
          detail.container.config.name === "edge-proxy" ? 760 : 260,
        );
    const encoded = new TextEncoder().encode(full);
    const sliced = encoded.length > limit
      ? new TextDecoder().decode(encoded.subarray(encoded.length - limit))
      : full;
    return HttpResponse.json({ data: { logs: sliced } });
  }),

  http.get("/api/v1/container/containers/:id", async ({ params }) => {
    await delay(70);
    const id = decodeURIComponent(String(params.id));
    const detail = nativeContainers.find((c) => c.container.id === id);
    if (!detail) {
      return HttpResponse.json({ error_id: "container.not_found", message: "Container not found" }, { status: 404 });
    }
    return HttpResponse.json({ data: structuredClone(detail) });
  }),

  http.put("/api/v1/container/containers/:id", async ({ params, request }) => {
    await delay(130);
    const id = decodeURIComponent(String(params.id));
    const body = (await request.json()) as Container;
    const index = nativeContainers.findIndex((c) => c.container.id === id);
    if (index < 0) {
      return HttpResponse.json({ error_id: "container.not_found", message: "Container not found" }, { status: 404 });
    }
    const existing = nativeContainers[index]!;
    if (existing.container.update_at !== body.update_at) {
      return HttpResponse.json({ error_id: "config.conflict", message: "Stale update_at" }, { status: 409 });
    }
    if (nativeContainers.some((c) => c.container.id !== id && c.container.config.name === body.config.name)) {
      return HttpResponse.json(
        { error_id: "container.duplicate_name", message: "Container name already exists" },
        { status: 409 },
      );
    }
    const updated: Container = { ...structuredClone(body), id, update_at: nowMs() };
    nativeContainers[index] = { ...existing, container: updated };
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/container/containers/:id", async ({ params, request }) => {
    await delay(120);
    const id = decodeURIComponent(String(params.id));
    const force = new URL(request.url).searchParams.get("force") === "true";
    const existing = nativeContainers.find((c) => c.container.id === id);
    if (!existing) {
      return HttpResponse.json({ error_id: "container.not_found", message: "Container not found" }, { status: 404 });
    }
    if (existing.runtime.status === "running" && !force) {
      return HttpResponse.json(
        { error_id: "container.running", message: "Stop container first or enable force delete" },
        { status: 409 },
      );
    }
    nativeContainers = nativeContainers.filter((c) => c.container.id !== id);
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/container/containers/:id/start", async ({ params }) => {
    await delay(120);
    const id = decodeURIComponent(String(params.id));
    const detail = nativeContainers.find((c) => c.container.id === id);
    if (!detail) {
      return HttpResponse.json({ error_id: "container.not_found", message: "Container not found" }, { status: 404 });
    }
    detail.runtime = {
      ...detail.runtime,
      status: "running",
      pid: 6000 + Math.floor(Math.random() * 2000),
    };
    return HttpResponse.json({ data: structuredClone(detail.runtime) });
  }),

  http.post("/api/v1/container/containers/:id/restart", async ({ params }) => {
    await delay(140);
    const id = decodeURIComponent(String(params.id));
    const detail = nativeContainers.find((c) => c.container.id === id);
    if (!detail) {
      return HttpResponse.json({ error_id: "container.not_found", message: "Container not found" }, { status: 404 });
    }
    detail.runtime = {
      ...detail.runtime,
      status: "running",
      pid: 6000 + Math.floor(Math.random() * 2000),
    };
    return HttpResponse.json({ data: structuredClone(detail.runtime) });
  }),

  http.post("/api/v1/container/containers/:id/stop", async ({ params }) => {
    await delay(120);
    const id = decodeURIComponent(String(params.id));
    const detail = nativeContainers.find((c) => c.container.id === id);
    if (!detail) {
      return HttpResponse.json({ error_id: "container.not_found", message: "Container not found" }, { status: 404 });
    }
    detail.runtime = { status: "stopped", created: detail.runtime.created };
    return HttpResponse.json({ data: null });
  }),

  // ---- Native Images ----
  http.get("/api/v1/container/images", async () => {
    await delay(55);
    return HttpResponse.json({ data: structuredClone(nativeImages) });
  }),

  http.get("/api/v1/container/images/tasks", async () => {
    await delay(50);
    return HttpResponse.json({ data: advanceNativeTasks() });
  }),

  http.post("/api/v1/container/images/pull", async ({ request }) => {
    await delay(110);
    const body = (await request.json()) as ContainerImagePullReq;
    const ref = body.tag ? `${body.image_name}:${body.tag}` : body.image_name.includes(":") ? body.image_name : `${body.image_name}:latest`;
    const id = `npull-${makeHex(6)}`;
    nativePullTasks.set(id, {
      pollsRemaining: 2,
      task: {
        id,
        image_name: ref,
        complete: false,
        layers: {
          blob0: { id: "blob0", current: 2_097_152, total: 10_485_760 },
        },
      },
    });
    return HttpResponse.json({ data: id });
  }),

  http.delete("/api/v1/container/images/:id", async ({ params }) => {
    await delay(110);
    const id = decodeURIComponent(String(params.id));
    const before = nativeImages.length;
    nativeImages = nativeImages.filter((img) => img.id !== id);
    if (nativeImages.length === before) {
      return HttpResponse.json({ error_id: "container.image_not_found", message: "Image not found" }, { status: 404 });
    }
    return HttpResponse.json({ data: null });
  }),

  // ---- Native Bridge Networks ----
  http.get("/api/v1/container/networks", async () => {
    await delay(55);
    return HttpResponse.json({ data: structuredClone(nativeNetworks) });
  }),

  http.get("/api/v1/container/networks/:id", async ({ params }) => {
    await delay(60);
    const id = decodeURIComponent(String(params.id));
    const net = nativeNetworks.find((item) => item.id === id);
    if (!net) {
      return HttpResponse.json({ error_id: "container.network_not_found", message: "Network not found" }, { status: 404 });
    }
    return HttpResponse.json({ data: structuredClone(net) });
  }),

  http.post("/api/v1/container/networks", async ({ request }) => {
    await delay(120);
    const body = (await request.json()) as ContainerNetwork;
    if (nativeNetworks.some((n) => n.name === body.name || n.bridge_name === body.bridge_name)) {
      return HttpResponse.json(
        { error_id: "container.network_conflict", message: "Network name or bridge already exists" },
        { status: 409 },
      );
    }
    const created: ContainerNetwork = {
      ...structuredClone(body),
      id: `nnw-${makeHex(6)}`,
      update_at: nowMs(),
    };
    nativeNetworks = [...nativeNetworks, created];
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.put("/api/v1/container/networks/:id", async ({ params, request }) => {
    await delay(120);
    const id = decodeURIComponent(String(params.id));
    const body = (await request.json()) as ContainerNetwork;
    const index = nativeNetworks.findIndex((n) => n.id === id);
    if (index < 0) {
      return HttpResponse.json({ error_id: "container.network_not_found", message: "Network not found" }, { status: 404 });
    }
    const existing = nativeNetworks[index]!;
    if (existing.update_at !== body.update_at) {
      return HttpResponse.json({ error_id: "config.conflict", message: "Stale update_at" }, { status: 409 });
    }
    const updated: ContainerNetwork = { ...structuredClone(body), id, update_at: nowMs() };
    nativeNetworks[index] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/container/networks/:id", async ({ params }) => {
    await delay(110);
    const id = decodeURIComponent(String(params.id));
    if (nativeContainers.some((c) => c.container.network_id === id)) {
      return HttpResponse.json(
        { error_id: "container.network_in_use", message: "Bridge network is still used by a container" },
        { status: 409 },
      );
    }
    nativeNetworks = nativeNetworks.filter((n) => n.id !== id);
    return HttpResponse.json({ data: null });
  }),
];
