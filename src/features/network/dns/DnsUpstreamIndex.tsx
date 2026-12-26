import { useState } from "react";
import { Pencil, Plus, Server, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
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
  onHoverUpstream: (id: string | null) => void;
  onAddUpstream?: () => void;
  onEditUpstream: (upstream: DnsUpstreamIndexItem) => void;
  onDeleteUpstream: (upstream: DnsUpstreamIndexItem) => void;
}

export function DnsUpstreamIndex({
  upstreams, selectedUpstreamId, probedUpstreamId, onSelectUpstream, onHoverUpstream, onAddUpstream,
  onEditUpstream, onDeleteUpstream,
}: DnsUpstreamIndexProps) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = useState<DnsUpstreamIndexItem | null>(null);

  return (
    <aside data-slot="dns-upstream-index" aria-label={t("networkDns.upstreams.title")}
      className="min-w-0 bg-surface-subtle/20 xl:border-l xl:border-hairline">
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-hairline px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Server className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
          <h2 className="text-[13px] font-semibold">{t("networkDns.upstreams.title")}</h2>
          <span className="font-mono text-xs text-muted">{upstreams.length}</span>
        </div>
        {onAddUpstream ? (
          <Button type="button" variant="secondary" size="xs" data-action="add-dns-upstream" onClick={onAddUpstream}>
            <Plus className="size-3.5" aria-hidden="true" />{t("networkDns.upstreams.add")}
          </Button>
        ) : null}
      </div>
      {upstreams.length === 0 ? (
        <div className="space-y-1 px-4 py-8 text-center text-xs">
          <p className="font-medium">{t("networkDns.upstreams.emptyTitle")}</p>
          <p className="text-muted">{t("networkDns.upstreams.emptyDesc")}</p>
        </div>
      ) : (
        <ul className="divide-y divide-hairline">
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
              t("networkDns.upstreams.filterTip"),
            ].filter(Boolean).join(" · ");
            return (
              <li key={item.id} data-slot="dns-upstream-item" data-upstream-id={item.id}
                data-selected={selected ? "true" : undefined} data-probed={probed ? "true" : undefined}
                onMouseEnter={() => onHoverUpstream(item.id)} onMouseLeave={() => onHoverUpstream(null)}
                className={cn("grid min-h-13 min-w-0 grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-2 px-3 py-1.5",
                  selected || probed ? "bg-accent-soft/55" : "hover:bg-surface-subtle/45")}>
                <Tooltip content={details}>
                  <button type="button" data-action="filter-by-upstream"
                    aria-pressed={selected} onClick={() => onSelectUpstream(selected ? null : item.id)}
                    className="min-w-0 cursor-pointer rounded-sm text-left text-xs leading-tight outline-accent hover:text-accent focus-visible:outline-2">
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="min-w-0 truncate text-[13px] font-semibold">{item.displayName}</span>
                      <span className="shrink-0"><ProtocolPill mode={item.modeKind} /></span>
                    </span>
                    <span className="flex min-w-0 items-baseline gap-1.5 text-muted">
                      <span className="min-w-0 truncate font-mono">{item.endpointSummary}</span>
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
      )}
      <ConfirmDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={t("networkDns.upstreams.deleteConfirmTitle")}
        description={t(deleteTarget?.ruleCount ? "networkDns.upstreams.deleteConfirmInUseDesc" : "networkDns.upstreams.deleteConfirmDesc",
          { name: deleteTarget?.displayName ?? "", count: deleteTarget?.ruleCount ?? 0 })}
        confirmLabel={t("networkDns.upstreams.deleteConfirmAction")}
        onConfirm={() => { if (deleteTarget) onDeleteUpstream(deleteTarget); }} />
    </aside>
  );
}
