import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router";
import { fetchRouterCapabilities, fetchRouterInfo } from "@/lib/api/system";
import { evaluateRouterCompatibility, MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import { queryKeys } from "@/lib/query-keys";

const probeOptions = { staleTime: 5 * 60_000, retry: false } as const;
const storagePrefix = __VISTA_MOCK__ ? "landscape_vista_mock_compat" : "landscape_vista_compat";

function useDismissal(version: string | null) {
  const key = version
    ? `${storagePrefix}/${window.location.host}/${version}/${MIN_SUPPORTED_LANDSCAPE_VERSION}`
    : null;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const saved = useMemo(() => {
    try {
      return key !== null && localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }, [key]);

  function dismiss() {
    if (!key) return;
    setDismissedKey(key);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Keep the notice folded for this visit even if persistence is unavailable.
    }
  }
  return { dismissed: saved || dismissedKey === key, dismiss };
}

// One authenticated shell owns both probes. A missing optional endpoint must not hide the version.
export function useRouterSystemQuery() {
  const info = useQuery({
    ...probeOptions,
    queryKey: queryKeys.system.info,
    queryFn: ({ signal }) => fetchRouterInfo(signal),
  });
  const modules = useQuery({
    ...probeOptions,
    queryKey: queryKeys.system.capabilities,
    queryFn: ({ signal }) => fetchRouterCapabilities(signal),
  });

  const details = info.data ?? (info.isError ? null : undefined);
  const version = details?.version;
  const status = evaluateRouterCompatibility(version);
  const label = version && status !== "unknown" ? `v${version.replace(/^v/, "")}` : version;
  const needsNotice = status === "outdated" || status === "newer";
  const dismissal = useDismissal(needsNotice && label ? label : null);

  return {
    info: details,
    capabilities: modules.data !== undefined ? modules.data : modules.isError ? null : undefined,
    infoError: info.isError,
    capabilitiesError: modules.isError,
    status,
    version: label,
    notice: needsNotice && details && label ? { ...dismissal, status, version: label, info: details } : null,
    isFetching: info.isFetching || modules.isFetching,
    refresh() {
      void info.refetch();
      void modules.refetch();
    },
  };
}

export type CompatibilityNotice = NonNullable<ReturnType<typeof useRouterSystemQuery>["notice"]>;

export function useRouterSystem() {
  return useOutletContext<ReturnType<typeof useRouterSystemQuery>>();
}
