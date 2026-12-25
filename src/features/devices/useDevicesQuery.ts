import { useQuery } from "@tanstack/react-query";
import { fetchDeviceInventory } from "@/lib/api/devices";
import { queryKeys } from "@/lib/query-keys";

const DEVICES_POLL_MS = 5_000;

export function useDevicesQuery(options?: { paused?: boolean }) {
  const paused = options?.paused ?? false;
  return useQuery({
    queryKey: queryKeys.devices.all,
    queryFn: ({ signal }) => fetchDeviceInventory(signal),
    staleTime: 2_000,
    refetchInterval: paused ? false : DEVICES_POLL_MS,
    refetchIntervalInBackground: false,
    retry: 1,
  });
}
