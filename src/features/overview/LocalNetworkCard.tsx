import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Button } from "@/components/ui/button";
import { Card, CardFooter, CardHeader } from "@/components/ui/card";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import { cn, formatBitRateInline } from "@/lib/utils";

export function LocalNetworkCard({ lan }: { lan: OverviewSnapshot["lan"] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <Card padding="none" className="@container/lan col-span-full flex min-w-0 flex-col tabular-nums @min-[65rem]/workspace:col-span-1">
      <CardHeader wrap>
        <h2 className="text-sm font-semibold">
          <GuideHoverCard topic="lan" facts={[
            { label: t("overview.lan.ports"), value: lan.ports.filter((port) => port.ifaceName).length },
            { label: t("overview.lan.active"), value: lan.online },
            { label: t("overview.lan.discovered"), value: lan.discovered },
            { label: t("overview.lan.boundLabel"), value: lan.bound },
          ]}>{t("overview.lan.title")}</GuideHoverCard>
        </h2>
        <span className="text-xs text-muted">{t("overview.lan.online", { online: lan.online, total: lan.discovered })}</span>
      </CardHeader>
      <div className="flex flex-1 items-center px-3.5 py-1 @min-[23rem]/lan:px-4">
        <div className="flex shrink-0 flex-col items-center gap-1 text-[0.6875rem] text-muted">
          <DeviceArtwork kind="router" className="size-9 @min-[23rem]/lan:size-11" />
          <span>{t("overview.lan.router")}</span>
        </div>
        <span aria-hidden="true" className="ml-1 h-px w-2.5 shrink-0 bg-muted/30 @min-[23rem]/lan:w-4" />
        <ul className="flex min-w-0 flex-1 flex-col self-stretch">
          {lan.ports.map((port) => (
            <li key={port.ifaceName ?? "?"} className="group flex flex-1 items-center gap-2">
              <span aria-hidden="true" className="relative w-3 shrink-0 self-stretch @min-[23rem]/lan:w-4">
                <span className="absolute inset-y-0 left-0 border-l border-muted/30 group-first:top-1/2 group-last:bottom-1/2" />
                <span className="absolute inset-x-0 top-1/2 h-px bg-muted/30" />
                <span className={cn("absolute top-1/2 -right-0.5 size-1.5 -translate-y-1/2 rounded-full",
                  port.dhcp === "running" ? "bg-healthy" : "bg-muted/50")} />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5 py-1.5 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <strong className="font-mono font-medium">{port.ifaceName ?? t("overview.lan.unknown")}</strong>
                    <span className="text-[0.6875rem] text-muted">
                      {port.dhcp === "running" ? t("overview.lan.dhcp") : t("overview.lan.dhcpState", {
                        state: t(port.dhcp === "unknown" ? "status.unknownService" : `status.${port.dhcp}`),
                      })}
                    </span>
                  </div>
                  <span className="text-muted">{t("overview.lan.counts", { online: port.online, total: port.discovered })}</span>
                </div>
                {port.downloadBps === null || port.uploadBps === null ? (
                  <span className="text-muted">{t("overview.lan.noRates")}</span>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.6875rem] @min-[23rem]/lan:text-xs">
                    <span className="flex items-center gap-1">
                      <ArrowDown className="size-3 text-download" aria-label={t("overview.download")} />
                      {formatBitRateInline(port.downloadBps)}
                    </span>
                    <span className="flex items-center gap-1">
                      <ArrowUp className="size-3 text-upload" aria-label={t("overview.upload")} />
                      {formatBitRateInline(port.uploadBps)}
                    </span>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
      <CardFooter>
        <span>{t("overview.lan.bound", { count: lan.bound })}</span>
        <Button variant="ghost" size="xs" onClick={() => navigate("/devices")}>
          {t("overview.viewAllDevices")}<ChevronRight className="size-3.5" />
        </Button>
      </CardFooter>
    </Card>
  );
}
