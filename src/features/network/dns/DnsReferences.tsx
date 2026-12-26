import { ArrowRight, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { flowColorForId } from "@/lib/domain/flow-colors";
import { DnsRuleActionCell, DnsSourcesCell, ProtocolPill } from "./DnsBadges";
import type { DnsPipelineRule, DnsUpstreamIndexItem } from "./dns-workbench-model";

export type DnsReference =
  | { kind: "rule"; rule: DnsPipelineRule; upstream?: DnsUpstreamIndexItem }
  | { kind: "upstream"; upstream: DnsUpstreamIndexItem; rules: readonly DnsPipelineRule[] };

export function DnsReferences({ reference, desktop, onClose, onRule, onUpstream }: {
  reference: DnsReference;
  desktop: boolean;
  onClose: () => void;
  onRule: (flowId: number, id: string) => void;
  onUpstream: (id: string) => void;
}) {
  const { t } = useTranslation();
  const rule = reference.kind === "rule" ? reference.rule : null;
  const title = rule
    ? rule.config.name.trim() || `#${rule.index}`
    : reference.upstream?.displayName ?? "";
  const body = (
    <div data-slot="dns-reference-details" className="space-y-2 text-xs">
      {rule && (
        <>
          <FlowChip label={`#${rule.flowId}`} color={flowColorForId(rule.flowId)} />
          <DnsSourcesCell sources={rule.config.source} empty={t("networkDns.pipeline.catchAllChip")} />
          <DnsRuleActionCell mark={rule.config.mark} filter={rule.config.filter} />
        </>
      )}
      {reference.upstream ? (
        <div className="grid gap-1">
          <span className="text-muted">{t("networkDns.columns.upstream")}</span>
          {rule ? (
            <button type="button" data-action="inspect-upstream-reference" className="flex min-w-0 cursor-pointer items-center gap-2 text-left text-accent hover:underline"
              onClick={() => { if (reference.upstream) onUpstream(reference.upstream.id); }}>
              <span className="min-w-0 [overflow-wrap:anywhere]">{reference.upstream.displayName}</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 font-mono">
              <ProtocolPill mode={reference.upstream.modeKind} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{reference.upstream.endpointSummary}</span>
            </div>
          )}
        </div>
      ) : <p className="text-danger">{t("networkDns.pipeline.missingUpstream")}</p>}
      {reference.kind === "upstream" && (
        <div className="border-t border-hairline pt-2">
          <h3 className="font-medium">{t("networkDns.workbench.references", { count: reference.rules.length })}</h3>
          {reference.rules.length ? (
            <ul className="divide-y divide-hairline">
              {reference.rules.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => onRule(item.flowId, item.id)}
                    className="flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2 text-left hover:text-accent">
                    <FlowChip label={`#${item.flowId}`} color={flowColorForId(item.flowId)} />
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.config.name.trim() || `#${item.index}`}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="pt-1 text-muted">{t("networkDns.upstreams.unused")}</p>}
        </div>
      )}
    </div>
  );

  return desktop ? (
    <aside aria-label={title} className="flex max-h-[calc(var(--workspace-height)-2rem)] min-h-0 flex-col">
      <header className="flex min-h-8 shrink-0 items-center justify-between gap-2 border-b border-hairline pl-3">
        <h2 className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{title}</h2>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={t("networkDns.workbench.closeInspector")} onClick={onClose}>
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-3">{body}</div>
    </aside>
  ) : (
    <ResponsiveDrawer open onOpenChange={(open) => { if (!open) onClose(); }} variant="sheet"
      title={title} closeLabel={t("networkDns.workbench.closeInspector")}>
      {body}
    </ResponsiveDrawer>
  );
}
