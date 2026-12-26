import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { NormalizedApiError } from "@/lib/api/client";
import { fetchGeoOverview } from "@/lib/api/geo";
import { queryKeys } from "@/lib/query-keys";

const GEO_IDLE_POLL_MS = 15_000;
const GEO_ACTIVE_TASK_POLL_MS = 2_000;

export function useGeoOverviewQuery(options?: { paused?: boolean }) {
  const paused = options?.paused ?? false;
  return useQuery({
    queryKey: queryKeys.geo.all,
    queryFn: ({ signal }) => fetchGeoOverview(signal),
    staleTime: 1_500,
    refetchInterval: (query) => {
      if (paused) return false;
      const data = query.state.data;
      const activeTasks = (data?.sites.tasks?.length ?? 0) + (data?.ips.tasks?.length ?? 0);
      return activeTasks > 0 ? GEO_ACTIVE_TASK_POLL_MS : GEO_IDLE_POLL_MS;
    },
    refetchIntervalInBackground: false,
    retry: 1,
  });
}

export function triggerGeoBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function sanitizeGeoFilename(name: string, ext: "dat" | "snapshot"): string {
  const clean = name.trim().replace(/[^a-zA-Z0-9._-]+/g, "_") || "geo-source";
  return `${clean}.${ext}`;
}

export function formatGeoApiError(t: TFunction, cause: unknown): string {
  const error = cause as Partial<NormalizedApiError> | null | undefined;
  switch (error?.errorId) {
    case "geo.raw_dat_missing":
      return t("geo.errors.rawDatMissing");
    case "geo.task_cancelled":
      return t("geo.errors.taskCancelled");
    case "geo.duplicate_name":
      return t("geo.errors.conflict");
    case "config.conflict":
      return t("geo.errors.stale");
    default:
      if (typeof error?.message === "string" && error.message.trim().length > 0) {
        return t("geo.errors.actionFailed", { message: error.message.trim() });
      }
      return t("geo.errors.genericFailed");
  }
}

export function formatGeoScheduleTime(epochSeconds: number | null, locale: string): string | null {
  if (!epochSeconds || !Number.isFinite(epochSeconds) || epochSeconds <= 0) return null;
  const ms = epochSeconds > 10_000_000_000 ? epochSeconds : epochSeconds * 1000;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return null;
  }
}
