import { useEffect, useRef, useState } from "react";
import { Radio, RefreshCw, Unplug } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { Sparkline } from "@/components/ui/sparkline";
import type { LinkHealthState, WanLinkSummary } from "@/lib/domain/overview";
import { cn, formatBitRateInline, formatLatency } from "@/lib/utils";

function badgeVariantForLink(state: LinkHealthState): "healthy" | "warn" | "danger" | "neutral" {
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

function LinkTrend({ link, className }: { link: WanLinkSummary; className: string }) {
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
  return <Sparkline points={link.sparklineMs} variant="area" tone="latency" size="md" />;
}

interface WanActionFeedback {
  tone: "healthy" | "warn";
  message: string;
}

function MockWanActions({ link }: { link: WanLinkSummary }) {
  const { t } = useTranslation();
  const [wanBusyAction, setWanBusyAction] = useState<"probe" | "reconnect" | null>(null);
  const [wanFeedback, setWanFeedback] = useState<WanActionFeedback | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function runMockWanAction(action: "probe" | "reconnect") {
    window.clearTimeout(timer.current);
    setWanBusyAction(action);
    setWanFeedback(null);
    timer.current = window.setTimeout(() => {
      setWanBusyAction(null);
      if (action === "probe") {
        if (link.state === "offline" || link.latencyMs === null) {
          setWanFeedback({
            tone: "warn",
            message: t("overview.wanDrawer.probeOffline", { iface: link.ifaceName }),
          });
        } else {
          setWanFeedback({
            tone: link.state === "degraded" ? "warn" : "healthy",
            message: t("overview.wanDrawer.probeOk", {
              ms: link.latencyMs,
              loss: link.packetLossPct ?? 0,
            }),
          });
        }
      } else {
        if (link.state === "offline") {
          setWanFeedback({
            tone: "warn",
            message: t("overview.wanDrawer.reconnectOffline", { iface: link.ifaceName }),
          });
        } else {
          setWanFeedback({
            tone: "healthy",
            message: t("overview.wanDrawer.reconnectOk", { iface: link.ifaceName }),
          });
        }
      }
    }, action === "probe" ? 420 : 560);
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          disabled={wanBusyAction !== null || !link.probeEnabled}
          onClick={() => runMockWanAction("probe")}
        >
          <Radio
            className={cn(
              "h-3.5 w-3.5 text-ink",
              wanBusyAction === "probe" && "animate-pulse",
            )}
          />
          {t(
            wanBusyAction === "probe"
              ? "overview.wanDrawer.probing"
              : "overview.wanDrawer.runProbe",
          )}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          disabled={wanBusyAction !== null}
          onClick={() => runMockWanAction("reconnect")}
        >
          <RefreshCw
            className={cn(
              "h-3.5 w-3.5 text-muted",
              wanBusyAction === "reconnect" && "animate-spin",
            )}
          />
          {t(
            wanBusyAction === "reconnect"
              ? "overview.wanDrawer.reconnecting"
              : "overview.wanDrawer.reconnect",
          )}
        </Button>
      </div>
      {wanFeedback ? (
        <Card padding="xs" tone={wanFeedback.tone === "warn" ? "warn" : "subtle"}>
          <p
            className={cn(
              "text-xs font-medium tabular-nums",
              wanFeedback.tone === "warn" ? "text-warn" : "text-ink",
            )}
          >
            {wanFeedback.message}
          </p>
        </Card>
      ) : null}
    </>
  );
}

export function WanDetailDrawer({ link, capture, onClose }: {
  link: WanLinkSummary;
  capture: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const subtitle = !link.probeEnabled ? t("overview.probeOff") : link.lastProbeSecondsAgo !== null
    ? t("overview.probeAgo", { sec: link.lastProbeSecondsAgo }) : t(link.latencyMs === null ? "overview.noProbeYet" : "status.running");

  return (
    <ResponsiveDrawer
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={link.name}
      subtitle={subtitle}
      closeLabel={t("overview.wanDrawer.close")}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t("overview.wanDrawer.close")}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              onClose();
              navigate(`/network/topology?${new URLSearchParams({ wan: link.id })}`);
            }}
          >
            {t("overview.wanDrawer.manageInNetwork")}
          </Button>
        </div>
      }
    >
      <div className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5 [overflow-wrap:anywhere]">
            <LinkArtwork media={link.media} className="h-5 w-5 shrink-0" />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-ink">{link.name}</span>
                <Badge variant={badgeVariantForLink(link.state)}>
                  {t(`status.${link.state}`)}
                </Badge>
              </div>
              <p className="font-mono text-xs text-muted">
                {link.ifaceName}
              </p>
            </div>
          </div>
          <LinkTrend link={link} className="h-6 w-24 shrink-0" />
        </div>
        {__VISTA_MOCK__ && !capture ? <MockWanActions link={link} /> : null}
        <dl className="divide-y divide-hairline text-xs">
          <KeyValueRow label={t("overview.wanDrawer.iface")} mono>
            {link.session.kind} · {link.session.physicalIface}
          </KeyValueRow>
          <KeyValueRow label={t("overview.wanDrawer.currentSpeed")}>
            ↓ {formatBitRateInline(link.downloadBps)} · ↑{" "}
            {formatBitRateInline(link.uploadBps)}
          </KeyValueRow>
          <KeyValueRow label={t("overview.wanDrawer.latencyLoss")}>
            {!link.probeEnabled ? t("overview.probeOff") : link.state === "offline" && link.latencyMs === null
              ? t("overview.noReply")
              : formatLatency(link.latencyMs)}
            {link.packetLossPct !== null
              ? ` · ${t("overview.packetLoss", { pct: link.packetLossPct })}`
              : ""}
          </KeyValueRow>
          <KeyValueRow label={t("overview.wanDrawer.ipv4")} mono>
            {link.addressHidden ? t("overview.capture.hidden") : link.ipv4 ?? t("overview.wanDrawer.notAssigned")}
          </KeyValueRow>
          <KeyValueRow label={t("overview.wanDrawer.ipv6")} mono>
            {link.ipv6Prefix ?? t("overview.wanDrawer.notAssigned")}
          </KeyValueRow>
        </dl>
        <h3 className="text-[0.8125rem] font-semibold">{t("overview.serviceLabel")}</h3>
        <dl className="divide-y divide-hairline text-xs">
          {(["session", "v4", "pd", "nat", "mss", "firewall", "healthCheck"] as const).map((key) => (
            <KeyValueRow variant="status" key={key} label={t(`overview.wanDrawer.${key}`)}>
              {key === "mss" && link.services.mssValue ? link.services.mssValue : null}
              <span className={link.services[key] === "stopped" ? "text-danger" : "text-muted"}>
                {t(link.services[key] === "unknown" ? "status.unknownService" : `status.${link.services[key]}`)}
              </span>
            </KeyValueRow>
          ))}
        </dl>
      </div>
    </ResponsiveDrawer>
  );
}
