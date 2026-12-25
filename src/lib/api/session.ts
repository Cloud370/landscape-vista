import { useSyncExternalStore } from "react";
import { queryClient } from "../query-client.ts";

type SessionNotice = "expired" | "signed_out";
type Identity = { token: string; username: string; expiresAtMs: number | null };
type StoredSession = { sessionId: string; token: string };
type Session = {
  sessionId: string | null;
  token: string | null;
  username: string | null;
  expiresAtMs: number | null;
  isAuthenticated: boolean;
  notice: SessionNotice | null;
};

const STORAGE_KEY = __VISTA_MOCK__ ? "landscape_vista_mock_session" : "landscape_vista_token";
const anonymous = { sessionId: null, token: null, username: null, expiresAtMs: null, isAuthenticated: false };

function nextSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Claims are for display and monotonic refresh ordering only. The router enforces expiry via 401
// so newly booted routers with unsynced NTP clocks never trap the user in a sign-in loop.
function readIdentity(token: string): Identity | null {
  try {
    const parts = token.split(".");
    const payload = parts[1];
    if (parts.length !== 3 || !parts[0] || !payload || !parts[2]) return null;
    const bytes = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const json = new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(bytes, (char) => char.charCodeAt(0)),
    );
    const { sub, exp } = JSON.parse(json) as { sub?: unknown; exp?: unknown };
    if (typeof sub !== "string" || !sub) return null;
    const expiresAtMs = typeof exp === "number" && Number.isSafeInteger(exp * 1000) ? exp * 1000 : null;
    return { token, username: sub, expiresAtMs };
  } catch {
    return null;
  }
}

function parseStored(raw: string | null): StoredSession | null {
  if (!raw) return null;
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as Partial<StoredSession>;
      if (typeof parsed.token === "string" && parsed.token && typeof parsed.sessionId === "string" && parsed.sessionId) {
        return { sessionId: parsed.sessionId, token: parsed.token };
      }
      return null;
    } catch {
      return null;
    }
  }
  // Backward compatibility with a bare JWT token saved by an earlier build.
  return { sessionId: "legacy", token: raw };
}

let current: Session = { ...anonymous, notice: null };
let generation = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSession() {
  return useSyncExternalStore(subscribe, () => current);
}

function publish(identity: Identity | null, sessionId: string | null, notice: SessionNotice | null, refresh = false) {
  current = identity && sessionId
    ? { sessionId, ...identity, isAuthenticated: true, notice: null }
    : { ...anonymous, notice };
  if (!refresh) {
    generation++;
    queryClient.clear();
  }
  for (const notify of listeners) notify();
}

function store(record: StoredSession | null) {
  try {
    // In the demo, distinguish an explicit sign-out ("") from a first visit (null).
    if (record === null) {
      if (__VISTA_MOCK__) localStorage.setItem(STORAGE_KEY, "");
      else localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // Keep the current tab usable when browser storage is unavailable.
  }
}

function endSession(notice: SessionNotice) {
  store(null);
  publish(null, null, notice);
}

export function signOut() {
  endSession("signed_out");
}

function readRawStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return current.token && current.sessionId
      ? JSON.stringify({ sessionId: current.sessionId, token: current.token })
      : null;
  }
}

function syncSession() {
  // A sleeping tab can resume after several storage events. Read the latest value.
  const saved = parseStored(readRawStored());
  if (saved && (saved.token !== current.token || saved.sessionId !== current.sessionId)) {
    const identity = readIdentity(saved.token);
    if (!identity) return endSession("expired");
    const sameSession = saved.sessionId === current.sessionId && identity.username === current.username;
    publish(identity, saved.sessionId, null, sameSession);
  } else if (!saved && current.token) {
    publish(null, null, "signed_out");
  }
}

export function initializeSession(initialToken?: string) {
  if (initialToken && readRawStored() === null) sessionManager.setToken(initialToken);
  else syncSession();
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) syncSession();
  });
  window.addEventListener("pageshow", syncSession);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncSession();
  });
}

export const sessionManager = {
  subscribe,
  getToken: () => current.token,
  getSessionId: () => current.sessionId,
  getGeneration: () => generation,

  setToken(token: string): boolean {
    const identity = readIdentity(token);
    if (!identity) return false;
    const sessionId = nextSessionId();
    store({ sessionId, token });
    publish(identity, sessionId, null);
    return true;
  },

  applyRefreshedToken(token: string, requestGeneration: number) {
    syncSession();
    if (requestGeneration !== generation || !current.sessionId) return;
    const next = readIdentity(token);
    if (!next || next.username !== current.username) return;
    if (current.expiresAtMs !== null && next.expiresAtMs !== null && next.expiresAtMs <= current.expiresAtMs) return;
    store({ sessionId: current.sessionId, token });
    publish(next, current.sessionId, null, true);
  },

  expire(requestGeneration: number, authorization: unknown) {
    syncSession();
    if (requestGeneration === generation && current.token && authorization === `Bearer ${current.token}`) {
      endSession("expired");
    }
  },
};
