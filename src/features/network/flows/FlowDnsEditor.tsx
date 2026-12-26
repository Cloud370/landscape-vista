import { lazy, Suspense, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { buildFlowLanes, buildUpstreamIndex } from "../dns/dns-workbench-model";
import { dnsWorkbenchQuery } from "../dns/useDnsRules";
import type { FlowDnsRule } from "./flow-directory-model";

const DnsRuleModal = lazy(() => import("../dns/DnsRuleModal").then(({ DnsRuleModal }) => ({ default: DnsRuleModal })));

export function FlowDnsEditor({ flowId, names, rule, onClose, onReload }: {
  flowId: number;
  names: ReadonlyMap<number, string>;
  rule: FlowDnsRule | null;
  onClose: () => void;
  onReload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const query = useQuery(dnsWorkbenchQuery);
  const flowLanes = useMemo(() => query.data ? buildFlowLanes(query.data, names) : [], [query.data, names]);
  const upstreams = useMemo(() => query.data ? buildUpstreamIndex(query.data) : [], [query.data]);
  const title = t(rule ? "networkFlows.inspector.editDns" : "networkFlows.inspector.newDns");
  const pending = <ModalDialog open title={title} onOpenChange={(open) => { if (!open) onClose(); }}>
    <p role="status" className="text-sm text-muted">
      {t(query.isError ? "networkFlows.inspector.dnsEditUnavailable" : "common.loading")}
    </p>
    {query.isError && <div className="mt-3">
      <Button type="button" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
        {t("common.retry")}
      </Button>
    </div>}
  </ModalDialog>;

  if (!query.data) return pending;
  return (
    <Suspense fallback={pending}>
      <DnsRuleModal open rule={rule} defaultFlowId={flowId} flowLanes={flowLanes} upstreams={upstreams}
        onOpenChange={(open) => { if (!open) onClose(); }} onReload={async () => { await Promise.all([query.refetch(), onReload()]); }} />
    </Suspense>
  );
}
