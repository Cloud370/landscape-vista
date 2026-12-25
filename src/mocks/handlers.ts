import { http, HttpResponse, delay } from "msw";
import { getOverviewForCurrentScenario } from "./scenarios";

export const demoCredentials = { username: "root", password: "root" };

export function mockVersion() {
  const { hash, search } = window.location;
  return new URLSearchParams(hash.split("?")[1]).get("routerVersion")
    ?? new URLSearchParams(search).get("routerVersion")
    ?? "0.29.2";
}

const bootTime = Math.floor(Date.now() / 1000) - 77 * 3600;

function encode(data: object) {
  return btoa(JSON.stringify(data)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// Only the demo reads these claims. This token is never accepted by a router.
export function demoToken() {
  const claims = { sub: demoCredentials.username, exp: Math.floor(Date.now() / 1000) + 3600 };
  return `${encode({ typ: "JWT", alg: "mock" })}.${encode(claims)}.vista-demo`;
}

let failures = 0;
let windowStart = 0;
let blockedUntil = 0;

function rateLimited() {
  return HttpResponse.json({ error_id: "auth.too_many_attempts" }, { status: 429 });
}

export const handlers = [
  http.post("/api/auth/login", async ({ request }) => {
    const credentials = await request.json() as { username?: string; password?: string };
    await delay(320);
    const now = Date.now();
    if (blockedUntil > 0) {
      if (blockedUntil > now) return rateLimited();
      blockedUntil = 0;
      failures = 0;
      windowStart = 0;
    }
    if (credentials?.username === demoCredentials.username && credentials.password === demoCredentials.password) {
      failures = 0;
      windowStart = 0;
      return HttpResponse.json({ data: { success: true, token: demoToken() } });
    }
    if (now - windowStart >= 300_000 || failures === 0) {
      windowStart = now;
      failures = 0;
    }
    // Matches Landscape's LoginRateLimiter: the 5th failure arms lockout, and the 6th+ receives 429.
    if (++failures >= 5) {
      blockedUntil = now + 30_000;
    }
    return HttpResponse.json({ error_id: "auth.invalid_credentials" }, { status: 401 });
  }),

  http.get("/api/v1/system/info", () => HttpResponse.json({
    data: {
      landscape_version: mockVersion(),
      host_name: "vista-edge",
      system_name: "Debian GNU/Linux",
      os_version: "13",
      kernel_version: "6.12.48-amd64",
      cpu_arch: "x86_64",
      start_at: bootTime,
    },
  })),

  http.get("/api/v1/system/info/capabilities", () => HttpResponse.json({
    data: ["gateway", "metric_persistent", "mem_track", "container"],
  })),

  http.get("/api/v1/vista/overview", async () => {
    await delay(120);
    return HttpResponse.json({
      data: getOverviewForCurrentScenario(),
    });
  }),
];
