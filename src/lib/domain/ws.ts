export type LandscapeWsEndpoint =
  | { kind: "pty"; shell?: string; rows?: number; cols?: number; pixelWidth?: number; pixelHeight?: number }
  | { kind: "docker-tasks" }
  | { kind: "container-tasks" }
  | { kind: "iface-dump"; ifaceName: string };

export function buildLandscapeWsUrl(
  endpoint: LandscapeWsEndpoint, { origin, token }: { origin: string; token: string | null },
) {
  if (!token?.trim()) throw new Error("WebSocket requires an authenticated session");
  const url = new URL(new URL(origin).origin);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new TypeError("Invalid router origin");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  switch (endpoint.kind) {
    case "pty": {
      url.pathname = "/api/ws/pty/sessions";
      if (endpoint.shell !== undefined) url.searchParams.set("shell", endpoint.shell);
      const dimensions = {
        rows: endpoint.rows, cols: endpoint.cols,
        pixel_width: endpoint.pixelWidth, pixel_height: endpoint.pixelHeight,
      };
      for (const [key, value] of Object.entries(dimensions)) {
        if (value === undefined) continue;
        if (!Number.isInteger(value) || value < 0 || value > 65535) throw new RangeError("Invalid PTY size");
        url.searchParams.set(key, String(value));
      }
      break;
    }
    case "docker-tasks":
      url.pathname = "/api/ws/docker/tasks";
      break;
    case "container-tasks":
      url.pathname = "/api/ws/container/tasks";
      break;
    case "iface-dump":
      if (!endpoint.ifaceName || endpoint.ifaceName === "." || endpoint.ifaceName === "..") {
        throw new TypeError("Invalid interface name");
      }
      url.pathname = `/api/ws/dump/${encodeURIComponent(endpoint.ifaceName)}`;
      break;
  }
  url.searchParams.set("token", token);
  return url.toString();
}

export interface ReconnectOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export function nextReconnectDelayMs(attempt: number, options: ReconnectOptions = {}) {
  const { baseDelayMs = 500, maxDelayMs = 30_000 } = options;
  const base = Number.isFinite(baseDelayMs) && baseDelayMs >= 1 ? baseDelayMs : 500;
  const cap = Number.isFinite(maxDelayMs) && maxDelayMs >= 1 ? maxDelayMs : 30_000;
  const exponent = Math.max(0, Math.floor(attempt) || 0);
  return Math.min(base * 2 ** exponent, cap, 2_147_483_647);
}

export function shouldReconnectClose(code: number, intentional: boolean) {
  // Retry transient transport/server failures. Normal, protocol and policy closes are terminal.
  return !intentional && [1001, 1005, 1006, 1011, 1012, 1013, 1014].includes(code);
}
