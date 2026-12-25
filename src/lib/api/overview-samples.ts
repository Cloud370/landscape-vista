import type { OverviewReading } from "../domain/overview-live";
import { overviewSample, withOverviewHistory } from "../domain/overview-history.ts";

export const OVERVIEW_POLL_MS = 5_000;
const windowMs = 15 * 60_000;
const capacity = Math.ceil(windowMs / OVERVIEW_POLL_MS) + 1;

export function overviewPollInterval(
  status: "pending" | "error" | "success",
  intervalMs = OVERVIEW_POLL_MS,
): number | false {
  return status === "error" ? false : intervalMs;
}

// Only chart readings survive a poll. Neither credentials nor raw router payloads enter the ring.
export function createOverviewSamples(generation: number) {
  const slots: ReturnType<typeof overviewSample>[] = [];
  let next = 0;
  return {
    reset(current: number) {
      if (generation === current) return;
      generation = current;
      slots.length = 0;
      next = 0;
    },
    record(requestGeneration: number, reading: OverviewReading) {
      if (generation !== requestGeneration) throw new DOMException("Session changed", "AbortError");
      const sample = overviewSample(reading);
      slots[next] = sample;
      next = (next + 1) % capacity;
      const ordered = slots.slice(next).concat(slots.slice(0, next));
      return withOverviewHistory(reading, ordered.filter(({ at }) => at >= sample.at - windowMs));
    },
  };
}
