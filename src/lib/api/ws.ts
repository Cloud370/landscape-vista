import { sessionManager } from "./session";

export type LandscapeWsEndpoint =
  | { kind: "pty" }
  | { kind: "docker-tasks" }
  | { kind: "container-tasks" }
  | { kind: "iface-dump"; ifaceName: string };

function resolveWsPath(endpoint: LandscapeWsEndpoint): string {
  switch (endpoint.kind) {
    case "pty":
      return "/api/ws/pty/sessions";
    case "docker-tasks":
      return "/api/ws/docker/tasks";
    case "container-tasks":
      return "/api/ws/container/tasks";
    case "iface-dump":
      return `/api/ws/dump/${encodeURIComponent(endpoint.ifaceName)}`;
  }
}

export function openLandscapeWebSocket(endpoint: LandscapeWsEndpoint): WebSocket {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const url = new URL(resolveWsPath(endpoint), `${protocol}//${window.location.host}`);
  const token = sessionManager.getToken();
  if (token) {
    url.searchParams.set("token", token);
  }
  return new WebSocket(url.toString());
}
