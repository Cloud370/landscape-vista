import type { TopDeviceSummary } from "@/lib/domain/overview";

export function overviewDevicePath({ deviceId, entryId }: Pick<TopDeviceSummary, "deviceId" | "entryId">) {
  return `/devices?${new URLSearchParams({ device: deviceId ?? entryId })}`;
}
