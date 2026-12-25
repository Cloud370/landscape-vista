import { Link } from "react-router";
import { Activity, GitBranch, Pin, UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import { formatNumber } from "@/lib/utils";
import { IpSourceBadge } from "./DeviceCells";
import { PresenceRibbon } from "./PresenceRibbon";
import type { DeviceRowView } from "./devices-model";

interface DeviceModalSummaryProps {
  row: DeviceRowView;
  isRegistered: boolean;
  canPinCurrentIp: boolean;
  pinNoticeIp: string | null;
  onFocusName: () => void;
  onPinCurrentIp: () => void;
  onClose: () => void;
}

export function DeviceModalSummary({
  row,
  isRegistered,
  canPinCurrentIp,
  pinNoticeIp,
  onFocusName,
  onPinCurrentIp,
  onClose,
}: DeviceModalSummaryProps) {
  const { t, i18n } = useTranslation();
  const primaryIp = row.ipv4 ?? row.ipv6Addrs[0]?.ip ?? null;
  const leaseExpiresFormatted = row.leaseExpiresAt
    ? new Date(row.leaseExpiresAt).toLocaleString(i18n.language, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : null;

  return (
    <>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {!isRegistered ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-action="register-this-device"
              onClick={onFocusName}
            >
              <UserPlus className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("devices.modal.registerAction")}</span>
            </Button>
          ) : canPinCurrentIp ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-action="pin-current-ip"
              onClick={onPinCurrentIp}
            >
              <Pin className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("devices.modal.pinIpAction")}</span>
            </Button>
          ) : null}

          {primaryIp ? (
            <>
              <Button variant="secondary" size="sm" asChild>
                <Link
                  to={`/insights/traffic?ip=${encodeURIComponent(primaryIp)}`}
                  onClick={onClose}
                >
                  <GitBranch className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
                  <span>{t("devices.modal.viewTraffic")}</span>
                </Link>
              </Button>
              <Button variant="secondary" size="sm" asChild>
                <Link
                  to={`/insights/connections?src=${encodeURIComponent(primaryIp)}`}
                  onClick={onClose}
                >
                  <Activity className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
                  <span>{t("devices.modal.viewConnections")}</span>
                </Link>
              </Button>
            </>
          ) : (
            <Tooltip content={t("devices.modal.noIpForInsights")}>
              <span className="inline-flex items-center gap-1.5 text-xs text-hint">
                {t("devices.modal.noIpForInsights")}
              </span>
            </Tooltip>
          )}
        </div>

        {pinNoticeIp ? (
          <p
            data-slot="pin-ip-notice"
            role="status"
            className="rounded-control border border-accent/25 bg-accent-soft/70 px-3 py-2 text-xs text-accent"
          >
            {t("devices.modal.pinIpNote", { ip: pinNoticeIp })}
          </p>
        ) : null}
      </div>

      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-muted">
          {t("devices.modal.sectionFacts")}
        </h3>
        <dl className="grid grid-cols-1 gap-2 rounded-control border border-hairline bg-surface-subtle/35 p-3 text-xs sm:grid-cols-2 sm:gap-3">
          <div className="min-w-0 space-y-1">
            <dt className="flex items-center gap-1 text-hint">
              <span>{t("devices.modal.facts.ipv4")}</span>
              <GuideHoverCard
                topic="deviceIpSource"
                facts={[
                  {
                    label: t("devices.modal.facts.ipv4"),
                    value: row.ipv4 ?? t("devices.modal.facts.none"),
                  },
                  {
                    label: t("devices.facets.source"),
                    value: t(`devices.source.${row.ipSource}`),
                  },
                ]}
              />
            </dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              {row.ipv4 ? (
                <>
                  <CopyChip
                    value={row.ipv4}
                    copyLabel={t("collection.copyValue", { value: row.ipv4 })}
                    copiedLabel={t("collection.copied")}
                    size="sm"
                    className="-ml-1"
                  />
                  <IpSourceBadge row={row} />
                </>
              ) : (
                <span className="font-mono text-hint">{t("devices.modal.facts.none")}</span>
              )}
            </dd>
            {leaseExpiresFormatted ? (
              <dd className="text-[0.6875rem] text-hint tabular-nums">
                {t("devices.modal.facts.leaseExpires")}: {leaseExpiresFormatted}
              </dd>
            ) : null}
          </div>

          <div className="min-w-0 space-y-1">
            <dt className="text-hint">{t("devices.modal.facts.mac")}</dt>
            <dd>
              {row.mac ? (
                <CopyChip
                  value={row.mac}
                  copyLabel={t("collection.copyValue", { value: row.mac })}
                  copiedLabel={t("collection.copied")}
                  size="sm"
                  className="-ml-1"
                />
              ) : (
                <span className="font-mono text-hint">{t("devices.modal.facts.none")}</span>
              )}
            </dd>
          </div>

          <div className="min-w-0 space-y-1">
            <dt className="text-hint">{t("devices.modal.facts.lan")}</dt>
            <dd className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
              {row.lanName ? (
                <>
                  <span>{row.lanName}</span>
                  {row.ifaceName && row.ifaceName !== row.lanName ? (
                    <span className="font-mono text-[0.6875rem] text-muted">
                      ({row.ifaceName})
                    </span>
                  ) : null}
                </>
              ) : row.ifaceName ? (
                <span className="font-mono">{row.ifaceName}</span>
              ) : (
                <span className="font-normal text-hint">
                  {t("devices.modal.facts.unassigned")}
                </span>
              )}
            </dd>
          </div>

          <div className="min-w-0 space-y-1">
            <dt className="text-hint">{t("devices.modal.facts.ipv6")}</dt>
            <dd className="space-y-1">
              {row.ipv6Addrs.length > 0 ? (
                row.ipv6Addrs.map((addr) => (
                  <div key={addr.ip} className="flex min-w-0 items-center gap-1.5">
                    <CopyChip
                      value={addr.ip}
                      copyLabel={t("collection.copyValue", { value: addr.ip })}
                      copiedLabel={t("collection.copied")}
                      size="xs"
                      className="-ml-1 min-w-0"
                    />
                    <span className="shrink-0 rounded-badge bg-surface px-1 py-0.5 text-[0.625rem] leading-none text-hint">
                      {t(`devices.ipv6Source.${addr.source}`)}
                    </span>
                  </div>
                ))
              ) : (
                <span className="font-mono text-hint">{t("devices.modal.facts.none")}</span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-muted">
          {t("devices.modal.sectionLive")}
        </h3>
        <div className="space-y-3 rounded-control border border-hairline bg-surface-subtle/35 p-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <span className="block text-[0.6875rem] text-hint">
                {t("devices.modal.live.rate")}
              </span>
              {row.rateState === "unavailable" ? (
                <span className="font-mono text-hint">{t("devices.modal.facts.none")}</span>
              ) : row.rateState === "silent" ? (
                <RateStack
                  download={0}
                  upload={0}
                  unitMode="bps"
                  silent
                  silentLabel={t("devices.rate.silent")}
                />
              ) : row.rateState === "idle" ? (
                <span className="text-hint">{t("devices.rate.idle")}</span>
              ) : (
                <RateStack
                  download={row.downloadBps}
                  upload={row.uploadBps}
                  unitMode="bps"
                  layout="inline"
                />
              )}
            </div>

            <div className="space-y-0.5 text-right tabular-nums">
              <span className="block text-[0.6875rem] text-hint">
                {t("devices.modal.live.connections")}
              </span>
              <span className="font-medium text-ink">
                {row.activeConnections !== null
                  ? formatNumber(row.activeConnections)
                  : t("devices.modal.facts.none")}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 border-t border-hairline pt-2.5">
            <div className="flex items-center gap-1 text-[0.6875rem] text-hint">
              <span>{t("devices.modal.live.presence")}</span>
              <GuideHoverCard
                topic="devicePresence"
                facts={[
                  {
                    label: t("devices.modal.live.presence"),
                    value: row.presence.known
                      ? `${row.presence.activeCount}/${row.presence.totalCount}`
                      : t("devices.presence.unknown"),
                  },
                ]}
              />
            </div>
            <PresenceRibbon presence={row.presence} variant="expanded" />
          </div>
        </div>
      </section>
    </>
  );
}
