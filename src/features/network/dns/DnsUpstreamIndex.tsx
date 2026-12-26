import { Pencil, Plus, Server, ShieldCheck, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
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
  onAddUpstream: () => void;
  onEditUpstream: (upstream: DnsUpstreamIndexItem) => void;
  onDeleteUpstream: (upstream: DnsUpstreamIndexItem) => void;
}

export function DnsUpstreamIndex({
  upstreams,
  selectedUpstreamId,
  probedUpstreamId,
  onSelectUpstream,
  onHoverUpstream,
  onAddUpstream,
  onEditUpstream,
  onDeleteUpstream,
}: DnsUpstreamIndexProps) {
  const { t } = useTranslation();

  return (
    <aside
      data-slot="dns-upstream-index"
      aria-label={t("networkDns.upstreams.title")}
      className="min-w-0 border-t border-hairline bg-surface-subtle/20 xl:border-t-0"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-2.5 sm:px-5 xl:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Server className="size-3.5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="truncate text-[0.8125rem] font-semibold text-ink">
            {t("networkDns.upstreams.title")}
          </h2>
          <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted tabular-nums">
            {t("networkDns.upstreams.count", { count: upstreams.length })}
          </span>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="xs"
          data-action="add-dns-upstream"
          onClick={onAddUpstream}
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          <span>{t("networkDns.upstreams.add")}</span>
        </Button>
      </div>

      {/* Empty or Responsive Rail/Strip */}
      {upstreams.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <p className="text-xs font-medium text-ink">{t("networkDns.upstreams.emptyTitle")}</p>
          <p className="max-w-xs text-xs leading-relaxed text-muted">
            {t("networkDns.upstreams.emptyDesc")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-1 xl:gap-1.5 xl:p-3">
          {upstreams.map((item) => {
            const isSelected = selectedUpstreamId === item.id;
            const isProbed = probedUpstreamId === item.id;
            const bindSummary = [item.bindAddr4, item.bindAddr6].filter(Boolean).join(", ");
            const showBootstrapIps = item.modeKind !== "plaintext" && item.config.ips.length > 0;

            return (
              <div
                key={item.id}
                data-slot="dns-upstream-item"
                data-upstream-id={item.id}
                data-selected={isSelected ? "true" : undefined}
                data-probed={isProbed ? "true" : undefined}
                onMouseEnter={() => onHoverUpstream(item.id)}
                onMouseLeave={() => onHoverUpstream(null)}
                className={cn(
                  "group relative rounded-control border transition-colors",
                  isSelected
                    ? "border-accent bg-accent-soft/65 shadow-card"
                    : isProbed
                      ? "border-accent/60 bg-accent-soft/45"
                      : "border-hairline bg-surface hover:border-accent/40 hover:bg-surface-subtle/50",
                )}
              >
                <div className="flex items-start justify-between gap-2 p-2.5">
                  {/* Clickable Main Area to Reverse-Highlight & Filter */}
                  <button
                    type="button"
                    data-action="filter-by-upstream"
                    aria-pressed={isSelected}
                    onClick={() => onSelectUpstream(isSelected ? null : item.id)}
                    className="min-w-0 flex-1 cursor-pointer space-y-1.5 text-left focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <ProtocolPill mode={item.modeKind} />
                      <span className="min-w-0 truncate text-xs font-semibold text-ink">
                        {item.displayName}
                      </span>
                      {isProbed ? (
                        <Badge variant="accent" size="sm">
                          {t("networkDns.probe.matchedBadge")}
                        </Badge>
                      ) : null}
                    </div>

                    <div className="truncate font-mono text-[0.6875rem] text-muted">
                      {item.endpointSummary}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] tabular-nums">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-badge px-1.5 py-0.5 font-medium",
                          item.ruleCount > 0
                            ? isSelected
                              ? "bg-accent text-on-accent"
                              : "bg-surface-subtle text-ink"
                            : "bg-surface-subtle/60 text-hint",
                        )}
                      >
                        {item.ruleCount > 0
                          ? t(
                              item.ruleCount === 1
                                ? "networkDns.upstreams.refCountOne"
                                : "networkDns.upstreams.refCount",
                              { count: item.ruleCount },
                            )
                          : t("networkDns.upstreams.unused")}
                      </span>

                      {showBootstrapIps ? (
                        <span className="truncate font-mono text-hint">
                          {item.config.ips.slice(0, 2).join(", ")}
                        </span>
                      ) : null}

                      {item.hasBindConfig ? (
                        <span className="rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.625rem] text-muted">
                          {t("networkDns.upstreams.bindTag", { addr: bindSummary })}
                        </span>
                      ) : null}

                      {item.config.enable_ip_validation ? (
                        <Tooltip content={t("networkDns.upstreams.ipValidation")}>
                          <span className="inline-flex items-center text-cache">
                            <ShieldCheck className="size-3" strokeWidth={1.9} aria-hidden="true" />
                          </span>
                        </Tooltip>
                      ) : null}
                    </div>
                  </button>

                  {/* Edit & Delete Actions (sibling buttons, never nested!) */}
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Tooltip content={t("networkDns.upstreams.editUpstream")}>
                      <button
                        type="button"
                        data-action="edit-dns-upstream"
                        aria-label={t("networkDns.upstreams.editUpstream")}
                        onClick={() => onEditUpstream(item)}
                        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-control text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <Pencil className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </Tooltip>

                    <ConfirmDialog
                      trigger={
                        <button
                          type="button"
                          data-action="delete-dns-upstream"
                          aria-label={t("networkDns.upstreams.deleteUpstream")}
                          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-control text-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          <Trash2 className="size-3" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      }
                      title={t("networkDns.upstreams.deleteConfirmTitle")}
                      description={
                        item.ruleCount > 0
                          ? t("networkDns.upstreams.deleteConfirmInUseDesc", {
                              name: item.displayName,
                              count: item.ruleCount,
                            })
                          : t("networkDns.upstreams.deleteConfirmDesc", {
                              name: item.displayName,
                            })
                      }
                      confirmLabel={t("networkDns.upstreams.deleteConfirmAction")}
                      onConfirm={() => onDeleteUpstream(item)}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
