import assert from "node:assert/strict";
import { test } from "node:test";
import {
  containerExits,
  mapDocker,
  mapNative,
  pageContainerLogs,
  prepareNativeContainer,
} from "../../src/lib/domain/containers.ts";
import {
  appendTerminalOutput,
  buildDockerRawSpec,
  buildDockerRestartSpec,
  clampContainersTab,
  compactImageDigest,
  filterDockerContainers,
  filterNativeContainers,
  formatNativeArgv,
  formatNativeEnvLines,
  indexDockerExits,
  lookupDockerExit,
  mergePullTasks,
  parseNativeArgv,
  parseContainerTasksWsMessage,
  parseDockerTasksWsMessage,
  parseKeyValueRows,
  parseNativeEnvLines,
  resolveAvailableTabs,
  stripAnsiSequences,
  splitNativePullReference,
  summarizeLogTailPage,
  summarizeShipyardStage,
} from "../../src/features/services/containers/containers-workbench-model.ts";

function buildSampleBundle({ includeRoutes = true, includeNative = true } = {}) {
  const docker = mapDocker(
    { t: "running" },
    [
      {
        Id: "d-1",
        Names: ["/edge-proxy"],
        Image: "registry.example/edge-proxy:2.4",
        State: "running",
        Status: "Up 4 days",
        Created: 1_760_000_000,
        HostConfig: { NetworkMode: "br-egress" },
      },
      {
        Id: "d-2",
        Names: ["/metrics-agent"],
        Image: "registry.example/metrics-agent:0.9",
        State: "exited",
        Status: "Exited (0)",
        Created: 1_760_000_100,
        HostConfig: { NetworkMode: "bridge" },
      },
    ],
    [
      {
        Id: "sha256:9f2c8b01a4e570118b73f9e0",
        RepoTags: ["registry.example/edge-proxy:2.4"],
        Size: 40_000_000,
        Containers: -1,
      },
    ],
    [
      {
        id: "dnw-1",
        name: "br-egress",
        iface_name: "br-e910a2",
        driver: "bridge",
        ip_info: { subnet_ip: "198.51.100.0", prefix: 24, gateway: "198.51.100.1" },
        containers: { "d-1": { name: "edge-proxy" } },
        options: {},
      },
    ],
    [{ id: "dt-1", img_name: "registry.example/new-app:1.0", complete: false, layer_current_info: {} }],
  );

  const native = includeNative
    ? mapNative(
        [
          {
            // Intentional namesake matching Docker "edge-proxy"
            container: {
              id: "n-1",
              enable: true,
              network_mode: "bridge",
              network_id: "nnw-1",
              ipv4: "192.0.2.20",
              mac: "02:42:c0:00:02:14",
              config: { name: "edge-proxy", image: "registry.example/dns-relay:1.8" },
            },
            runtime: { status: "running", pid: 4821 },
          },
          {
            container: {
              id: "n-2",
              enable: false,
              network_mode: "none",
              config: { name: "archive-job", image: "registry.example/archive:0.4" },
            },
            runtime: { status: "stopped" },
          },
        ],
        [{ id: "sha256:aa11bb22", references: ["registry.example/dns-relay:1.8"] }],
        [
          {
            id: "nnw-1",
            name: "lan-services",
            bridge_name: "br-ldapps",
            gateway: "192.0.2.1",
            prefix: 24,
            enable: true,
          },
        ],
        [
          {
            id: "nt-1",
            image_name: "registry.example/failed-img:1.0",
            complete: true,
            error: "manifest not found",
            layers: {},
          },
        ],
      )
    : null;

  const routes = includeRoutes
    ? {
        ipv4_lan: [],
        ipv4_wan: [
          {
            owner: { Netns: "edge-proxy" },
            info: {
              default_route: false,
              gateway_ip: "198.51.100.1",
              iface_ip: "198.51.100.10",
              iface_name: "veth-edge-proxy",
              ifindex: 21,
              is_docker: true,
              weight: 10,
            },
          },
        ],
        ipv6_lan: [],
        ipv6_wan: [],
      }
    : null;

  return { docker, native, exits: containerExits(docker, native, routes) };
}

test("strict Docker-only netns exit matching never leaks to native namesakes and preserves unknown states", () => {
  const bundle = buildSampleBundle({ includeRoutes: true, includeNative: true });
  const exitMap = indexDockerExits(bundle.exits);

  // Domain exits include both runtimes, but native namesake has registered=false and target=null.
  const nativeExit = bundle.exits.find((e) => e.runtime === "native" && e.name === "edge-proxy");
  assert.ok(nativeExit);
  assert.equal(nativeExit.registered, false);
  assert.equal(nativeExit.target, null);

  // Index only maps Docker containers by name.
  assert.deepEqual(lookupDockerExit(exitMap, "edge-proxy"), {
    registered: true,
    target: { t: "netns", container_name: "edge-proxy" },
  });
  assert.deepEqual(lookupDockerExit(exitMap, "metrics-agent"), {
    registered: false,
    target: { t: "netns", container_name: "metrics-agent" },
  });
  assert.deepEqual(lookupDockerExit(exitMap, "archive-job"), {
    registered: null,
    target: null,
  });
  assert.deepEqual(lookupDockerExit(exitMap, null), {
    registered: null,
    target: null,
  });

  // When routing status is unavailable, Docker exit registration stays honestly null.
  const noRoutes = buildSampleBundle({ includeRoutes: false, includeNative: true });
  const unknownMap = indexDockerExits(noRoutes.exits);
  assert.equal(lookupDockerExit(unknownMap, "edge-proxy").registered, null);
  assert.equal(summarizeShipyardStage(noRoutes, [], true).registeredExits, null);
});

test("summarizeShipyardStage computes runtime counts, honors capability gating, and counts Docker-only exits", () => {
  const bundle = buildSampleBundle({ includeRoutes: true, includeNative: true });
  const merged = mergePullTasks({
    dockerTasks: bundle.docker.tasks,
    nativeTasks: bundle.native?.tasks,
    includeNative: true,
  });

  const withNative = summarizeShipyardStage(bundle, merged, true);
  assert.deepEqual(withNative, {
    dockerState: "running",
    dockerRunning: 1,
    dockerTotal: 2,
    nativeRunning: 1,
    nativeTotal: 2,
    registeredExits: 1,
    activePullTasks: 1,
    totalPullTasks: 2,
  });

  // Without native capability, native metrics stay null and native tabs clamp cleanly.
  const withoutNative = summarizeShipyardStage(bundle, merged, false);
  assert.equal(withoutNative.nativeRunning, null);
  assert.equal(withoutNative.nativeTotal, null);
  assert.deepEqual(resolveAvailableTabs(false), ["docker", "images", "networks"]);
  assert.deepEqual(resolveAvailableTabs(true), ["docker", "native", "images", "networks"]);
  assert.equal(clampContainersTab("native", false), "docker");
  assert.equal(clampContainersTab("native", true), "native");

  // Stopped Docker service keeps counts honestly null.
  const stoppedDocker = {
    docker: mapDocker({ t: "stop" }, null, null, null, null),
    native: null,
    exits: [],
  };
  const stoppedSummary = summarizeShipyardStage(stoppedDocker, [], false);
  assert.equal(stoppedSummary.dockerState, "stopped");
  assert.equal(stoppedSummary.dockerRunning, null);
  assert.equal(stoppedSummary.dockerTotal, null);
  assert.equal(stoppedSummary.registeredExits, null);
});

test("mergePullTasks combines HTTP and WS task updates, ranks active before failed/completed, and guards totals", () => {
  const wsDocker = parseDockerTasksWsMessage([
    {
      id: "dt-1",
      img_name: "registry.example/new-app:1.0",
      complete: false,
      layer_current_info: {
        l1: { id: "l1", current: 500, total: 1000 },
        l2: { id: "l2", current: 500, total: 500 },
      },
    },
    {
      id: "dt-done",
      img_name: "registry.example/cached:2.0",
      complete: true,
      layer_current_info: {},
    },
  ]);

  const wsNative = parseContainerTasksWsMessage({
    data: [
      {
        id: "nt-indet",
        image_name: "registry.example/no-total:latest",
        complete: false,
        layers: {
          b1: { id: "b1", current: 1024 },
        },
      },
    ],
  });

  const merged = mergePullTasks({
    dockerTasks: [{ id: "dt-1", image: "registry.example/new-app:1.0", complete: false }],
    nativeTasks: [{ id: "nt-fail", image: "registry.example/bad:1.0", complete: true, failed: true }],
    liveDockerTasks: wsDocker,
    liveNativeTasks: wsNative,
    includeNative: true,
  });

  assert.deepEqual(
    merged.map((t) => `${t.runtime}:${t.id}:${t.complete ? "done" : "active"}:${t.failed ? "fail" : "ok"}`),
    [
      "docker:dt-1:active:ok",
      "native:nt-indet:active:ok",
      "native:nt-fail:done:fail",
      "docker:dt-done:done:ok",
    ],
  );

  // Determinate progress computes exact percent; missing layer total never invents a fake percentage.
  assert.equal(merged[0].progress?.percent, 67);
  assert.equal(merged[0].progress?.completedLayers, 1);
  assert.equal(merged[0].progress?.totalLayers, 2);
  assert.equal(merged[1].progress?.percent, null);
  assert.equal(merged[1].progress?.bytesCurrent, 1024);
  assert.equal(merged[1].progress?.bytesTotal, null);

  // Excluding native drops all native tasks.
  const dockerOnly = mergePullTasks({
    dockerTasks: [{ id: "dt-1", image: "registry.example/new-app:1.0", complete: false }],
    nativeTasks: [{ id: "nt-fail", image: "registry.example/bad:1.0", complete: true, failed: true }],
    liveDockerTasks: wsDocker,
    liveNativeTasks: wsNative,
    includeNative: false,
  });
  assert.ok(dockerOnly.every((t) => t.runtime === "docker"));

  // Incremental Docker ImgPullEvent uses task_id (not layer id), accumulates layers, and preserves REST completion.
  const afterLayer1 = parseDockerTasksWsMessage({
    task_id: "pull1",
    img_name: "registry.example/edge:1.0",
    id: "layer1",
    current: 500,
    total: 1000,
  });
  const afterLayer2 = parseDockerTasksWsMessage(
    {
      task_id: "pull1",
      img_name: "registry.example/edge:1.0",
      id: "layer2",
      current: 500,
      total: 500,
    },
    afterLayer1,
  );
  assert.deepEqual(afterLayer2.map((task) => task.key), ["docker:pull1"]);
  assert.equal(afterLayer2[0].progress?.totalLayers, 2);
  assert.equal(afterLayer2[0].progress?.completedLayers, 1);
  assert.equal(afterLayer2[0].progress?.percent, 67);

  const mergedWithDoneRest = mergePullTasks({
    dockerTasks: [{ id: "pull1", image: "registry.example/edge:1.0", complete: true }],
    liveDockerTasks: afterLayer2,
    includeNative: false,
  });
  assert.deepEqual(
    mergedWithDoneRest.map((task) => `${task.key}:${task.complete ? "done" : "active"}`),
    ["docker:pull1:done"],
  );
  assert.equal(mergedWithDoneRest[0].progress?.totalLayers, 2);
});

test("summarizeLogTailPage mirrors chronological newest-first paging and honest atLimit truncation", () => {
  const raw = Array.from({ length: 12 }, (_, idx) => `line-${String(idx + 1).padStart(2, "0")}`).join("\n") + "\n";

  const newest = pageContainerLogs(raw, { tailBytes: 1024, page: 1, pageSize: 5 });
  assert.deepEqual(newest.lines, ["line-08", "line-09", "line-10", "line-11", "line-12"]);
  const newestSummary = summarizeLogTailPage(newest, 1024);
  assert.deepEqual(newestSummary, {
    isEmpty: false,
    page: 1,
    pages: 3,
    lineCount: 5,
    canGoOlder: true,
    canGoNewer: false,
    atLimit: false,
    tailBytes: 1024,
  });

  const oldest = pageContainerLogs(raw, { tailBytes: 1024, page: 3, pageSize: 5 });
  assert.deepEqual(oldest.lines, ["line-01", "line-02"]);
  const oldestSummary = summarizeLogTailPage(oldest, 1024);
  assert.equal(oldestSummary.canGoOlder, false);
  assert.equal(oldestSummary.canGoNewer, true);

  // Truncated tail triggers honest atLimit badge.
  const truncated = pageContainerLogs(raw, { tailBytes: 32, page: 1, pageSize: 5 });
  assert.equal(summarizeLogTailPage(truncated, 32).atLimit, true);

  // Empty logs report 0 / 0 pages.
  const empty = pageContainerLogs("", { tailBytes: 1024, page: 1, pageSize: 50 });
  assert.deepEqual(summarizeLogTailPage(empty, 1024), {
    isEmpty: true,
    page: 0,
    pages: 0,
    lineCount: 0,
    canGoOlder: false,
    canGoNewer: false,
    atLimit: false,
    tailBytes: 1024,
  });
});

test("filtering, ANSI stripping, bounded terminal scrollback, and form parsers behave cleanly", () => {
  const bundle = buildSampleBundle({ includeRoutes: true, includeNative: true });
  const exitMap = indexDockerExits(bundle.exits);
  assert.deepEqual(
    filterDockerContainers(bundle.docker.containers, exitMap, { query: "", statusFilter: "exits" }).map((c) => c.name),
    ["edge-proxy"],
  );
  assert.deepEqual(
    filterDockerContainers(bundle.docker.containers, exitMap, { query: "metrics", statusFilter: "all" }).map((c) => c.name),
    ["metrics-agent"],
  );

  const netMap = new Map((bundle.native?.networks ?? []).map((n) => [n.id, n]));
  assert.deepEqual(
    filterNativeContainers(bundle.native?.containers, netMap, { query: "br-ldapps", statusFilter: "running" }).map((c) => c.name),
    ["edge-proxy"],
  );

  assert.equal(stripAnsiSequences("\x1B[32mok\x1B[0m\r\n\x1B]0;title\x07next"), "ok\nnext");
  assert.equal(appendTerminalOutput("a\nb\n", "c\nd\ne", 3), "c\nd\ne");

  assert.equal(compactImageDigest("sha256:9f2c8b01a4e570118b73f9e0"), "sha256:9f2c8b01a4e5");
  assert.deepEqual(
    parseKeyValueRows([
      { uid: "1", key: " 8080 ", value: " 80/tcp " },
      { uid: "2", key: "  ", value: "ignored" },
    ]),
    [{ key: "8080", value: "80/tcp" }],
  );

  const parsedEnv = parseNativeEnvLines("A=1\n# comment\nB=two=2\nbadline\n");
  assert.deepEqual(parsedEnv, { env: { A: "1", B: "two=2" }, invalidLines: ["badline"] });
  assert.equal(formatNativeEnvLines({ A: "1", B: "2" }), "A=1\nB=2");

  const rawSpec = buildDockerRawSpec({
    image: "registry.example/app:1.0",
    networkMode: "br-egress",
    extraJson: '{"Cmd":["--serve"],"HostConfig":{"Privileged":false}}',
  });
  assert.equal(rawSpec.ok, true);
  if (rawSpec.ok) {
    assert.deepEqual(rawSpec.body, {
      Image: "registry.example/app:1.0",
      Cmd: ["--serve"],
      HostConfig: { Privileged: false, NetworkMode: "br-egress" },
    });
  }
  assert.deepEqual(
    buildDockerRawSpec({ image: "registry.example/app:1.0", networkMode: "", extraJson: "[1,2]" }),
    { ok: false, code: "json" },
  );
});

test("the inline native pull field keeps registry ports and digest references intact", () => {
  assert.deepEqual(splitNativePullReference("registry.example:5443/project/image:2.4"), {
    image: "registry.example:5443/project/image", tag: "2.4",
  });
  assert.deepEqual(splitNativePullReference("registry.example:5443/project/image"), {
    image: "registry.example:5443/project/image", tag: null,
  });
  assert.deepEqual(splitNativePullReference("registry.example/project/image@sha256:aabb"), {
    image: "registry.example/project/image@sha256:aabb", tag: null,
  });
  assert.deepEqual(splitNativePullReference("alpine"), { image: "alpine", tag: null });
});

test("native container edits preserve argv boundaries and replace the environment in a versioned save", () => {
  const original = {
    id: "native-id",
    update_at: 42,
    network_mode: "none",
    config: {
      name: "sample",
      image: "registry.example/sample:1",
      entrypoint: ["/bin/sh", "-c"],
      args: ["echo hello world", "", "  trailing  ", "line\nbreak"],
      env: { KEEP: "a=b  ", REMOVE_ME: "test-value" },
      labels: { retained: "true" },
    },
  };
  const args = parseNativeArgv(formatNativeArgv(original.config.args));
  const entrypoint = parseNativeArgv(formatNativeArgv(original.config.entrypoint));
  assert.deepEqual(args, original.config.args);
  assert.deepEqual(entrypoint, original.config.entrypoint);
  assert.equal(parseNativeArgv('["valid", 12]'), null);
  assert.equal(parseNativeArgv("echo hello world"), null);

  const { env, invalidLines } = parseNativeEnvLines("KEEP=a=b  ");
  assert.deepEqual(invalidLines, []);
  const prepared = prepareNativeContainer(original, { remark: "edited", config: { args, entrypoint, env } });
  assert.equal(prepared.kind, "update");
  assert.equal(prepared.data.update_at, 42);
  assert.deepEqual(prepared.data.config, { ...original.config, env: { KEEP: "a=b  " } });
  assert.equal(original.config.env.REMOVE_ME, "test-value");

  const cleared = prepareNativeContainer(original, { config: { env: {} } });
  assert.deepEqual(cleared.data.config.env, {});
  const untouched = prepareNativeContainer(original, { remark: "another edit" });
  assert.deepEqual(untouched.data.config.env, original.config.env);
});

test("docker restart spec uses Rust on-failure:<max-retries> sentinel when retry count is set", () => {
  assert.deepEqual(buildDockerRestartSpec("none", "7"), {});
  assert.deepEqual(buildDockerRestartSpec("always", "7"), { restart: "always" });
  assert.deepEqual(buildDockerRestartSpec("on-failure", ""), { restart: "on-failure" });
  assert.deepEqual(buildDockerRestartSpec("on-failure", "7"), {
    restart: "on-failure:<max-retries>",
    restart_max_retries: 7,
  });
});
