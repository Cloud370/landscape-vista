import type { OverviewReading } from "../domain/overview-live";
import { overviewSample, withOverviewHistory } from "../domain/overview-history.ts";

export const OVERVIEW_POLL_MS = 5_000;
export const SESSION_RING_CAPACITY = 60;
const SESSION_STORAGE_KEY = "landscape_vista_overview_samples_v3";
const windowMs = 15 * 60_000;
const capacity = Math.ceil(windowMs / OVERVIEW_POLL_MS) + 1;

type Sample = ReturnType<typeof overviewSample>;
type NumericTriple = [downloadMbps: number | null, uploadMbps: number | null, latencyMs: number | null];

interface PersistedSample {
  at: number;
  cpu: number;
  memory: number | null;
  total: NumericTriple;
  links: Record<string, NumericTriple>;
}

interface PersistedEnvelope {
  sessionId: string | null;
  samples: PersistedSample[];
}

type SampleStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultSessionStorage(): SampleStorage | null {
  try {
    return typeof globalThis.sessionStorage !== "undefined" ? globalThis.sessionStorage : null;
  } catch {
    return null;
  }
}

function isFiniteOrNull(v: unknown): v is number | null {
  return v === null || (typeof v === "number" && Number.isFinite(v));
}

function isNumericTriple(v: unknown): v is NumericTriple {
  return Array.isArray(v) && v.length === 3 && v.every(isFiniteOrNull);
}

function serializeSample(sample: Sample): PersistedSample {
  const links: Record<string, NumericTriple> = {};
  for (const [id, point] of Object.entries(sample.links)) {
    links[id] = [point.downloadMbps, point.uploadMbps, point.latencyMs];
  }
  return {
    at: sample.at,
    cpu: sample.cpu,
    memory: sample.memory,
    total: [sample.total.downloadMbps, sample.total.uploadMbps, sample.total.latencyMs],
    links,
  };
}

function hydrateSample(raw: unknown): Sample | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<PersistedSample>;
  if (typeof item.at !== "number" || !Number.isFinite(item.at)) return null;
  if (typeof item.cpu !== "number" || !Number.isFinite(item.cpu)) return null;
  if (!isFiniteOrNull(item.memory)) return null;
  if (!isNumericTriple(item.total)) return null;
  const timeLabel = new Date(item.at).toTimeString().slice(0, 8);
  const toPoint = ([downloadMbps, uploadMbps, latencyMs]: NumericTriple) => ({
    timeLabel, downloadMbps, uploadMbps, latencyMs,
  });
  const links: Sample["links"] = {};
  if (item.links && typeof item.links === "object") {
    for (const [id, triple] of Object.entries(item.links)) {
      if (isNumericTriple(triple)) links[id] = toPoint(triple);
    }
  }
  return {
    at: item.at,
    cpu: item.cpu,
    memory: item.memory,
    total: toPoint(item.total),
    links,
  };
}

function readStoredSamples(storage: SampleStorage | null, expectedSessionId: string | null): Sample[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const envelope = parsed as Partial<PersistedEnvelope>;
    const storedSid = typeof envelope.sessionId === "string" ? envelope.sessionId : null;
    if (expectedSessionId !== null && storedSid !== expectedSessionId) {
      return [];
    }
    if (!Array.isArray(envelope.samples)) return [];
    const result: Sample[] = [];
    for (const entry of envelope.samples.slice(-SESSION_RING_CAPACITY)) {
      const sample = hydrateSample(entry);
      if (sample) result.push(sample);
    }
    return result;
  } catch {
    return [];
  }
}

function writeStoredSamples(
  storage: SampleStorage | null,
  sessionId: string | null,
  samples: readonly Sample[],
) {
  if (!storage) return;
  try {
    const envelope: PersistedEnvelope = {
      sessionId,
      samples: samples.slice(-SESSION_RING_CAPACITY).map(serializeSample),
    };
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota or privacy-mode failures; in-memory ring remains active.
  }
}

function clearStoredSamples(storage: SampleStorage | null) {
  if (!storage) return;
  try {
    storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function overviewPollInterval(
  status: "pending" | "error" | "success",
  intervalMs = OVERVIEW_POLL_MS,
): number | false {
  return status === "error" ? false : intervalMs;
}

// Only numeric chart readings, timestamps, and non-credential sessionId survive a poll or refresh.
// Credentials, tokens, IPs, hostnames, and raw router payloads never enter the ring.
export function createOverviewSamples(
  generation: number,
  options?: { storage?: SampleStorage | null; sessionId?: string | null },
) {
  const storage = options?.storage === undefined ? defaultSessionStorage() : options.storage;
  let activeSessionId: string | null = options?.sessionId ?? null;
  const slots: Sample[] = [];
  let next = 0;

  const hydrateForSession = (sessionId: string | null) => {
    slots.length = 0;
    next = 0;
    const hydrated = readStoredSamples(storage, sessionId);
    for (const sample of hydrated) {
      slots[next] = sample;
      next = (next + 1) % capacity;
    }
  };

  hydrateForSession(activeSessionId);

  return {
    syncGeneration(current: number, sessionId?: string | null) {
      generation = current;
      if (sessionId === undefined) return;
      if (activeSessionId === null && sessionId !== null) {
        activeSessionId = sessionId;
        hydrateForSession(sessionId);
        return;
      }
      if (activeSessionId !== sessionId) {
        activeSessionId = sessionId;
        slots.length = 0;
        next = 0;
        clearStoredSamples(storage);
      }
    },
    reset(current: number, sessionId: string | null = null) {
      const sessionChanged = sessionId !== activeSessionId;
      if (generation === current && !sessionChanged) return;
      generation = current;
      activeSessionId = sessionId;
      slots.length = 0;
      next = 0;
      clearStoredSamples(storage);
    },
    record(requestGeneration: number, reading: OverviewReading) {
      if (generation !== requestGeneration) throw new DOMException("Session changed", "AbortError");
      const sample = overviewSample(reading);
      const prevOrdered = slots.slice(next).concat(slots.slice(0, next));
      const lastRecorded = prevOrdered.at(-1);
      // Guard against client clock rollbacks: discard future-dated points so history.minutes never goes negative.
      if (lastRecorded && sample.at < lastRecorded.at) {
        slots.length = 0;
        next = 0;
      }
      slots[next] = sample;
      next = (next + 1) % capacity;
      const ordered = slots.slice(next).concat(slots.slice(0, next));
      const recent = ordered.filter(({ at }) => at >= sample.at - windowMs && at <= sample.at);
      writeStoredSamples(storage, activeSessionId, recent);
      return withOverviewHistory(reading, recent);
    },
  };
}
