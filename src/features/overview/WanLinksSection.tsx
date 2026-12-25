import { ArrowDown, ArrowUp, ChevronRight, Unplug } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { Badge } from "@/components/ui/badge";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import type { LinkHealthState, WanLinkSummary } from "@/lib/domain/overview";
import { cn, formatBitRate, formatLatency } from "@/lib/utils";
import { Sparkline } from "./Sparkline";

export function badgeVariantForLink(state: LinkHealthState): "healthy" | "warn" | "danger" | "neutral" {
  switch (state) {
    case "online":
      return "healthy";
    case "degraded":
      return "warn";
    case "offline":
      return "danger";
    default:
      return "neutral";
  }
}

export function LinkTrend({ link, className }: { link: WanLinkSummary; className: string }) {
  if (!link.probeEnabled) return null;
  if (link.state === "offline" && link.latencyMs === null) {
    return (
      <span aria-hidden="true" className={className}>
        <span className="flex size-full items-center gap-2 text-hint">
          <span className="flex-1 border-t border-dashed border-hairline" />
          <Unplug className="size-3.5" />
          <span className="flex-1 border-t border-dashed border-hairline" />
        </span>
      </span>
    );
  }
  return <Sparkline points={link.sparklineMs} className={cn("text-latency", className)} />;
}

function WanLinkCard({
  link,
  onSelect,
}: {
  link: WanLinkSummary;
  onSelect: (link: WanLinkSummary) => void;
}) {
  const { t } = useTranslation();
  const loss = link.packetLossPct;
  const rates = [
    { icon: ArrowDown, label: t("overview.download"), rate: formatBitRate(link.downloadBps) },
    { icon: ArrowUp, label: t("overview.upload"), rate: formatBitRate(link.uploadBps) },
  ];

  return (
    <div className="group @container relative w-full min-w-0 rounded-card border border-hairline bg-surface px-3.5 py-3 shadow-card transition-colors hover:border-muted/40 sm:px-4 sm:py-3.5 md:short:py-2.5">
      <button type="button" className="absolute inset-0 cursor-pointer rounded-card focus-visible:outline-2 focus-visible:outline-accent"
        aria-label={t("overview.wanDrawer.open", { name: link.name })}
        onClick={() => onSelect(link)}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-y-2 @min-[46rem]/single:grid-cols-[minmax(0,1fr)_auto] @min-[46rem]/single:gap-x-6 sm:gap-y-2.5 md:short:gap-y-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <LinkArtwork media={link.media} className="size-[18px] shrink-0" />
          <span className="truncate text-sm font-semibold text-ink">{link.name}</span>
          <span className="shrink-0 text-xs text-muted">
            <GuideHoverCard topic="wan" facts={[
              { label: t("overview.wanDrawer.session"), value: `${link.session.kind} · ${link.ifaceName}` },
              { label: t("overview.wanDrawer.iface"), value: link.session.physicalIface },
              { label: t("overview.probeLabel"), value: t(`status.${link.services.healthCheck}`) },
            ]}>{t(`status.${link.role}`)}</GuideHoverCard>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 @min-[46rem]/single:ml-1">
            <Badge variant={badgeVariantForLink(link.state)} dot>
              {t(`status.${link.state}`)}
            </Badge>
            <ChevronRight className="size-3.5 text-muted transition-transform group-hover:translate-x-0.5" />
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 tabular-nums @min-[46rem]/single:row-span-2 @min-[46rem]/single:gap-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 @min-[25rem]:gap-x-7">
            {rates.map(({ icon: Icon, label, rate }) => (
              <div key={label} className="flex items-baseline gap-1">
                <Icon
                  aria-hidden="true"
                  className={cn("size-3.5 self-center", Icon === ArrowDown ? "text-download" : "text-upload")}
                  strokeWidth={1.8}
                />
                <span className="sr-only">{label}</span>
                <span className="font-semibold tracking-tight @min-[21rem]:text-lg">{rate.value}</span>
                <span className="text-xs text-muted">{rate.unit}</span>
              </div>
            ))}
          </div>
          {link.probeEnabled ? <div className="flex shrink-0 items-center gap-2">
            <LinkTrend
              link={link}
              className={cn(
                "hidden h-5 w-16 @min-[27rem]:h-7 @min-[27rem]:w-24 @min-[32rem]:w-36",
                loss ? "@min-[23rem]:block" : "@min-[20rem]:block",
              )}
            />
            <div className="text-right font-mono text-xs">
              <span className="font-medium text-ink">
                {link.state === "offline" && link.latencyMs === null ? t("overview.noReply") : formatLatency(link.latencyMs)}
              </span>
              {loss !== null && loss > 0 ? (
                <p className="text-muted">
                  {t("overview.packetLoss", { pct: loss })}
                </p>
              ) : null}
            </div>
          </div> : null}
        </div>

        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted tabular-nums @min-[46rem]/single:justify-start @min-[46rem]/single:gap-x-4">
          <span className="font-mono">
            {link.ifaceName}
            {link.addressHidden
              ? link.session.physicalIface !== link.ifaceName && ` · ${link.session.physicalIface}`
              : ` · ${link.ipv4 ?? t("overview.wanDrawer.notAssigned")}`}
            {link.ipv6Prefix ? (
              <span className="hidden @min-[28rem]:inline @min-[46rem]/single:hidden @min-[55rem]/single:inline">
                 · {link.ipv6Prefix}
              </span>
            ) : null}
          </span>
          <span className="text-hint">
            {!link.probeEnabled ? t("overview.probeOff") : link.lastProbeSecondsAgo !== null
              ? t("overview.probeAgo", { sec: link.lastProbeSecondsAgo })
              : t(link.latencyMs === null ? "overview.noProbeYet" : "status.running")}
          </span>
        </div>
      </div>
    </div>
  );
}

export function WanLinksSection({ links, onSelect }: {
  links: WanLinkSummary[];
  onSelect: (link: WanLinkSummary) => void;
}) {
  if (!links.length) return null;
  return (
    <section className="grid grid-cols-1 gap-3 @min-[38rem]/workspace:grid-cols-2 sm:gap-4">
      {links.map((link) => (
        <div className="grid min-w-0 only:col-span-full only:@container/single" key={link.id}>
          <WanLinkCard link={link} onSelect={onSelect} />
        </div>
      ))}
    </section>
  );
}
