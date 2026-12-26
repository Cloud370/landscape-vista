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

export function useDnsRuleActions() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const inFlight = useRef(new Set<string>());
  const [busyRuleIds, setBusyRuleIds] = useState<ReadonlySet<string>>(() => new Set());

  async function write(rule: DnsRuleConfig, operation: (id: string) => Promise<void>) {
    const id = rule.id;
    if (!id || inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setBusyRuleIds(new Set(inFlight.current));
    try {
      await operation(id);
    } finally {
      inFlight.current.delete(id);
      setBusyRuleIds(new Set(inFlight.current));
    }
  }

  function toggleRule(rule: DnsRuleConfig, undo = false) {
    return write(rule, async () => {
      const enable = !rule.enable;
      const result = await saveDnsRule(rule, { enable });
      if (result.kind !== "success") {
        notify(t("networkDns.pipeline.toggleFailed"), "error");
        return;
      }
      notify(t(enable ? "networkDns.pipeline.ruleEnabledToast" : "networkDns.pipeline.ruleDisabledToast", {
        name: rule.name.trim() || `#${rule.index}`,
      }), "success", undo ? undefined : {
        label: t("common.undo"),
        onSelect: () => void toggleRule(result.data, true),
      });
    });
  }

  function deleteRule(rule: DnsRuleConfig) {
    return write(rule, async (id) => {
      const result = await deleteDnsRule(id);
      if (result.kind === "success") {
        notify(t("networkDns.pipeline.ruleDeletedToast", { name: rule.name.trim() || `#${rule.index}` }), "success");
      } else {
        notify(t("networkDns.pipeline.deleteFailed"), "error");
      }
    });
  }

  return { busyRuleIds, toggleRule, deleteRule };
}
