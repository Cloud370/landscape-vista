import { ledgerText } from "@/components/ui/table";
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame, ledgerGridRow } from "@/components/ui/ledger-frame";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ProtocolPill } from "./DnsBadges";
import type { DnsUpstreamIndexItem } from "./dns-workbench-model";

interface DnsUpstreamIndexProps {
  upstreams: readonly DnsUpstreamIndexItem[];
  selectedUpstreamId: string | null;
  probedUpstreamId: string | null;
  onSelectUpstream: (id: string | null) => void;
  onEditUpstream: (upstream: DnsUpstreamIndexItem) => void;
  onDeleteUpstream: (upstream: DnsUpstreamIndexItem) => void;
}

export function DnsUpstreamIndex({
  upstreams, selectedUpstreamId, probedUpstreamId, onSelectUpstream,
  onEditUpstream, onDeleteUpstream,
}: DnsUpstreamIndexProps) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = useState<DnsUpstreamIndexItem | null>(null);

  const protocolTags = [...new Set(upstreams.map((item) => item.modeKind))];
  const protocolLabel = (mode: DnsUpstreamIndexItem["modeKind"]) =>
    mode === "https" ? t("networkDns.upstreams.protocolDoh")
    : mode === "tls" ? t("networkDns.upstreams.protocolDot")
    : mode === "quic" ? t("networkDns.upstreams.protocolDoq")
    : t("networkDns.upstreams.protocolPlain");

  return (
    <div data-slot="dns-upstream-index">
      <LedgerFrame label={t("networkDns.upstreams.title")}
        headerClassName="grid grid-cols-[minmax(0,1fr)_3.5rem] gap-2"
        header={<>
          <span className="flex items-center gap-1">
            <GuideHoverCard
              topic="dnsUpstreams"
              facts={[
                { label: t("networkDns.kpi.upstreams"), value: upstreams.length },
                ...(protocolTags.length > 0 ? [{
                  label: t("networkDns.upstreamModal.mode"),
                  kind: "tags" as const,
                  chips: protocolTags.map((mode) => ({ text: protocolLabel(mode), tone: mode === "plaintext" ? "muted" as const : "accent" as const })),
                }] : []),
              ]}
            >
              {t("networkDns.upstreams.title")}
            </GuideHoverCard>
          </span>
          <span data-ledger-actions="">{t("networkDns.columns.actions")}</span>
        </>}
        state={upstreams.length ? undefined : { kind: "unconfigured", message: t("networkDns.upstreams.emptyTitle") }}>
        <ul>
          {upstreams.map((item) => {
            const selected = selectedUpstreamId === item.id;
            const probed = probedUpstreamId === item.id;
            const references = t(item.ruleCount === 0 ? "networkDns.upstreams.unused"
              : item.ruleCount === 1 ? "networkDns.upstreams.refCountOne" : "networkDns.upstreams.refCount", { count: item.ruleCount });
            const details = [
              item.displayName,
              item.endpointSummary,
              item.hasBindConfig ? t("networkDns.upstreams.bindTag", { addr: [item.bindAddr4, item.bindAddr6].filter(Boolean).join(", ") }) : "",
              item.config.enable_ip_validation ? t("networkDns.upstreams.ipValidation") : "",
              t("networkDns.workbench.inspectUpstream"),
            ].filter(Boolean).join(" · ");
            return (
              <li key={item.id} data-ledger-row="" data-slot="dns-upstream-item" data-upstream-id={item.id}
                data-selected={selected ? "true" : undefined} data-probed={probed ? "true" : undefined}
                className={cn(ledgerGridRow, "grid min-w-0 grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-2 py-1.5",
                  (selected || probed) && "bg-accent-soft/55")}>
                <Tooltip content={details}>
                  <button type="button" data-action="filter-by-upstream"
                    aria-pressed={selected} onClick={() => onSelectUpstream(selected ? null : item.id)}
                    className="min-w-0 cursor-pointer rounded-sm text-left text-xs leading-tight outline-accent hover:text-accent focus-visible:outline-2">
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className={cn("min-w-0 truncate", ledgerText.name)}>{item.displayName}</span>
                      <span className="shrink-0"><ProtocolPill mode={item.modeKind} /></span>
                    </span>
                    <span className="flex min-w-0 items-baseline gap-1.5 text-muted">
                      <span className={cn("min-w-0 truncate", ledgerText.secondaryReading)}>{item.endpointSummary}</span>
                      <span className="ml-auto shrink-0">{references}</span>
                    </span>
                  </button>
                </Tooltip>
                <div className="flex justify-end">
                  <Tooltip content={t("networkDns.upstreams.editUpstream")}>
                    <Button type="button" variant="ghost" size="icon-sm" data-action="edit-dns-upstream"
                      aria-label={`${t("networkDns.upstreams.editUpstream")} · ${item.displayName}`}
                      onClick={() => onEditUpstream(item)}>
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </Button>
                  </Tooltip>
                  <RowActionMenu label={`${t("networkDns.columns.actions")} · ${item.displayName}`}
                    items={[{ id: "delete", label: t("networkDns.upstreams.deleteUpstream"), icon: Trash2, tone: "danger",
                      onSelect: () => setDeleteTarget(item) }]} />
                </div>
              </li>
            );
          })}
        </ul>
      </LedgerFrame>
      <ConfirmDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={t("networkDns.upstreams.deleteConfirmTitle")}
        description={t(deleteTarget?.ruleCount ? "networkDns.upstreams.deleteConfirmInUseDesc" : "networkDns.upstreams.deleteConfirmDesc",
          { name: deleteTarget?.displayName ?? "", count: deleteTarget?.ruleCount ?? 0 })}
        confirmLabel={t("networkDns.upstreams.deleteConfirmAction")}
        onConfirm={() => { if (deleteTarget) onDeleteUpstream(deleteTarget); }} />
    </div>
  );
}
