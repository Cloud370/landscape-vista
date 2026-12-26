import { Box, Gauge, Pencil, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { Badge } from "@/components/ui/badge";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  formatKbpsRate,
  type CrossbarExitItem,
} from "./flows-workbench-model";

interface ExitCrossbarStripProps {
  exits: readonly CrossbarExitItem[];
  selectedExitKey: string | null;
  verdictSelectedIfaces: ReadonlySet<string>;
  onToggleExitFilter: (exitKey: string) => void;
  onClearExitFilter: () => void;
  onEditShaper: (exit: CrossbarExitItem) => void;
}

export function ExitCrossbarStrip({
  exits,
  selectedExitKey,
  verdictSelectedIfaces,
  onToggleExitFilter,
  onClearExitFilter,
  onEditShaper,
}: ExitCrossbarStripProps) {
  const { t } = useTranslation();

  const selectedExit = selectedExitKey
    ? exits.find((e) => e.exitKey === selectedExitKey) ?? null
    : null;

  const healthTone = (health: CrossbarExitItem["health"]) =>
    health === "online"
      ? "healthy"
      : health === "degraded"
        ? "warn"
        : health === "offline"
          ? "danger"
          : "hint";

  return (
    <section
      data-slot="exit-crossbar-strip"
      className="border-b border-hairline px-4 py-3 sm:px-5 lg:px-6"
    >
      {/* Strip header */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-tight text-ink">
            <Gauge className="size-3.5 shrink-0 text-accent" strokeWidth={1.8} aria-hidden="true" />
            <GuideHoverCard
              topic="cakeEgressShaper"
              facts={[
                {
                  label: t("networkFlows.crossbar.wanKind"),
                  value: exits.filter((e) => e.kind === "interface").length,
                },
                {
                  label: t("networkFlows.crossbar.netnsKind"),
                  value: exits.filter((e) => e.kind === "netns").length,
                },
              ]}
            >
              {t("networkFlows.crossbar.title")}
            </GuideHoverCard>
          </h2>
          <span className="rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] text-muted">
            {t("networkFlows.crossbar.egressOnlyNote")}
          </span>
        </div>

        {selectedExit ? (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted">
              {t("networkFlows.crossbar.filteringExit", { name: selectedExit.label })}
            </span>
            <button
              type="button"
              data-action="clear-exit-filter"
              onClick={onClearExitFilter}
              className="inline-flex cursor-pointer items-center gap-1 rounded-badge border border-accent/30 bg-accent-soft px-1.5 py-0.5 text-[0.6875rem] font-medium text-accent transition-colors hover:border-accent/50 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="size-3" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.crossbar.clearFilter")}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Crossbar Exit Columns + CAKE Nameplates */}
      {exits.length === 0 ? (
        <p className="py-2 text-xs text-muted">{t("networkFlows.crossbar.empty")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {exits.map((exit) => {
            const isSelected = selectedExitKey === exit.exitKey;
            const isVerdictPicked =
              Boolean(exit.ifaceName && verdictSelectedIfaces.has(exit.ifaceName));
            const sharedLabel =
              exit.sharedFlowCount > 0
                ? t("networkFlows.crossbar.sharedFlows", { count: exit.sharedFlowCount })
                : t("networkFlows.crossbar.sharedFlowsZero");

            return (
              <div
                key={exit.exitKey}
                data-slot="crossbar-exit-card"
                data-exit-key={exit.exitKey}
                data-selected={isSelected ? "true" : undefined}
                className={cn(
                  "flex min-w-0 flex-col justify-between overflow-hidden rounded-control border transition-colors",
                  isSelected
                    ? "border-accent bg-accent-soft/45 ring-1 ring-accent/30"
                    : isVerdictPicked
                      ? "border-healthy/45 bg-healthy-soft/35"
                      : "border-hairline bg-surface hover:border-muted/40",
                )}
              >
                {/* Top: Clickable Exit Crossbar Switch */}
                <Tooltip content={t("networkFlows.crossbar.filterTip")}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onToggleExitFilter(exit.exitKey)}
                    className="flex w-full cursor-pointer items-start justify-between gap-2 px-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {exit.kind === "interface" ? (
                        <LinkArtwork
                          media={exit.media ?? "ethernet"}
                          className="size-4 shrink-0"
                        />
                      ) : (
                        <Box
                          className="size-4 shrink-0 text-upload"
                          strokeWidth={1.65}
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <StatusDot
                            tone={healthTone(exit.health)}
                            size="sm"
                            hollow={exit.health === "unknown" || exit.health === "running"}
                          />
                          <span className="truncate text-xs font-semibold text-ink">
                            {exit.label}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.6875rem] text-muted tabular-nums">
                          {exit.ifaceName ? (
                            <span className="font-mono text-hint">{exit.ifaceName}</span>
                          ) : null}
                          <span>{t(`status.${exit.health}`)}</span>
                          <span>{sharedLabel}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {exit.isDefaultRoute ? (
                        <Badge variant="accent" size="sm">
                          {t("networkFlows.crossbar.defaultRoute")}
                        </Badge>
                      ) : (
                        <Badge variant="neutral" size="sm">
                          {t(
                            exit.kind === "interface"
                              ? "networkFlows.crossbar.wanKind"
                              : "networkFlows.crossbar.netnsKind",
                          )}
                        </Badge>
                      )}
                    </div>
                  </button>
                </Tooltip>

                {/* Bottom: CAKE Egress Shaper Nameplate (WAN links only) */}
                {exit.kind === "interface" ? (
                  <Tooltip content={t("networkFlows.crossbar.shaperEditTip")}>
                    <button
                      type="button"
                      data-action="edit-wan-shaper"
                      data-link-id={exit.id}
                      onClick={(event) => {
                        event.stopPropagation();
                        onEditShaper(exit);
                      }}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between gap-2 border-t px-3 py-1.5 text-left text-[0.6875rem] tabular-nums transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                        exit.shaperEnabled
                          ? "border-accent/20 bg-surface-subtle/70 text-ink hover:bg-accent-soft/50"
                          : exit.shaperConfigured
                            ? "border-hairline bg-surface-subtle/50 text-muted hover:bg-surface-subtle"
                            : "border-dashed border-hairline bg-surface-subtle/25 text-muted hover:bg-surface-subtle/70 hover:text-ink",
                      )}
                    >
                      {exit.shaperEnabled && exit.shaper ? (
                        <span className="flex min-w-0 items-center gap-1.5 font-mono font-medium">
                          <Gauge className="size-3 shrink-0 text-accent" strokeWidth={1.85} aria-hidden="true" />
                          <span className="truncate">
                            {t("networkFlows.crossbar.shaperActive", {
                              rate: formatKbpsRate(exit.shaper.egress_kbps),
                              diffserv: exit.shaper.diffserv ?? "diffserv4",
                            })}
                          </span>
                        </span>
                      ) : exit.shaperConfigured && exit.shaper ? (
                        <span className="flex min-w-0 items-center gap-1.5 font-mono text-hint">
                          <Gauge className="size-3 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                          <span className="truncate">
                            {t("networkFlows.crossbar.shaperPaused", {
                              rate: formatKbpsRate(exit.shaper.egress_kbps),
                            })}
                          </span>
                        </span>
                      ) : (
                        <span className="flex min-w-0 items-center gap-1 text-muted">
                          <Plus className="size-3 shrink-0 text-accent" strokeWidth={2} aria-hidden="true" />
                          <span className="truncate">{t("networkFlows.crossbar.shaperConfigure")}</span>
                        </span>
                      )}
                      <Pencil
                        className="size-3 shrink-0 text-hint"
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                    </button>
                  </Tooltip>
                ) : (
                  <div className="border-t border-hairline/70 bg-surface-subtle/25 px-3 py-1.5 text-[0.6875rem] text-hint">
                    {t("networkFlows.crossbar.netnsNoShaper")}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
