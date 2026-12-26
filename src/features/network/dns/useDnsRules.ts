import { useRef, useState } from "react";
import { queryOptions } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "@/components/ui/toast";
import { deleteDnsRule, fetchDnsConfigBundle, saveDnsRule } from "@/lib/api/dns";
import { queryKeys } from "@/lib/query-keys";
import type { DnsRuleConfig } from "./dns-workbench-model";

export const dnsWorkbenchQuery = queryOptions({
  queryKey: queryKeys.dns.all,
  queryFn: ({ signal }) => fetchDnsConfigBundle(signal),
  staleTime: 5_000,
  retry: 1,
});

export function useRuleWrites() {
  const inFlight = useRef(new Set<string>());
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set());

  async function runWrite<T>(key: string, operation: () => Promise<T>) {
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setBusyKeys(new Set(inFlight.current));
    try {
      return await operation();
    } finally {
      inFlight.current.delete(key);
      setBusyKeys(new Set(inFlight.current));
    }
  }

  return { busyKeys, runWrite };
}

export function useDnsRuleActions(writes: ReturnType<typeof useRuleWrites>, onWritten?: () => void) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { busyKeys, runWrite } = writes;

  function toggleRule(rule: DnsRuleConfig, undo = false) {
    const id = rule.id;
    if (!id) return;
    return runWrite(id, async () => {
      const enable = !rule.enable;
      const result = await saveDnsRule(rule, { enable });
      if (result.kind !== "success") {
        notify(t("networkDns.pipeline.toggleFailed"), "error");
        return;
      }
      onWritten?.();
      notify(t(enable ? "networkDns.pipeline.ruleEnabledToast" : "networkDns.pipeline.ruleDisabledToast", {
        name: rule.name.trim() || `#${rule.index}`,
      }), "success", undo ? undefined : {
        label: t("common.undo"),
        onSelect: () => void toggleRule(result.data, true),
      });
    });
  }

  function deleteRule(rule: DnsRuleConfig) {
    const id = rule.id;
    if (!id) return;
    return runWrite(id, async () => {
      const result = await deleteDnsRule(id);
      if (result.kind === "success") {
        onWritten?.();
        notify(t("networkDns.pipeline.ruleDeletedToast", { name: rule.name.trim() || `#${rule.index}` }), "success");
      } else {
        notify(t("networkDns.pipeline.deleteFailed"), "error");
      }
    });
  }

  return { busyRuleIds: busyKeys, toggleRule, deleteRule };
}
