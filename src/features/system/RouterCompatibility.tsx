import type { ReactElement, Ref } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, ChevronRight, X } from "lucide-react";
import { VistaLogo } from "@/components/icons/VistaLogo";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogClose, ModalDialog } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/tooltip";
import {
  LANDSCAPE_DOCS_URL, LANDSCAPE_RELEASES_URL, MIN_SUPPORTED_LANDSCAPE_VERSION,
  SUPPORTED_LANDSCAPE_SERIES, type RouterCompatibility,
} from "@/lib/domain/compatibility";
import type { CompatibilityNotice } from "./useRouterSystemQuery";

const tones = { supported: "healthy", outdated: "warn", newer: "accent", unknown: "neutral" } as const;
const minimum = `v${MIN_SUPPORTED_LANDSCAPE_VERSION}`;
const series = `v${SUPPORTED_LANDSCAPE_SERIES}.x`;

export function CompatibilityBadge({ status }: { status: RouterCompatibility }) {
  const { t } = useTranslation();
  return <Badge variant={tones[status]} size="md" dot>{t(`compat.status.${status}`)}</Badge>;
}

function VersionDialog({ notice, trigger, triggerTooltip }: {
  notice: CompatibilityNotice;
  trigger: ReactElement;
  triggerTooltip?: string;
}) {
  const { t, i18n } = useTranslation();
  const { info, status, version, dismissed, dismiss } = notice;
  const subtitle = [info.hostname, info.system, info.architecture].filter(Boolean).join(" · ");
  const guide = LANDSCAPE_DOCS_URL + (i18n.language === "zh-CN"
    ? "zh/intro/manual-deployment.html#升级-landscape-router"
    : "intro/manual-deployment.html#upgrade-landscape-router");

  return (
    <ModalDialog
      trigger={trigger}
      triggerTooltip={triggerTooltip}
      title={
        <span className="flex flex-wrap items-center justify-between gap-2">
          {t("compat.title")}
          <CompatibilityBadge status={status} />
        </span>
      }
      description={t(`compat.summary.${status}`)}
      footer={
        <>
          {!dismissed && (
            <DialogClose asChild>
              <Button type="button" size="sm" variant="ghost" onClick={dismiss} data-action="dismiss-version">
                {t("compat.dismiss")}
              </Button>
            </DialogClose>
          )}
          <DialogClose asChild>
            <Button type="button" size="sm">{t("command.close")}</Button>
          </DialogClose>
        </>
      }
    >
      <dl className="mt-4 divide-y divide-hairline rounded-card border border-hairline bg-surface/75 px-3.5 text-[13px]">
        <div className="grid grid-cols-[minmax(0,1fr)_fit-content(55%)] items-center gap-x-2 gap-y-1 py-3">
          <dt className="flex items-center gap-2 font-medium">
            <DeviceArtwork kind="router" className="size-4 shrink-0" />{t("compat.router")}
          </dt>
          <dd className="min-w-0 text-right font-mono font-semibold">{version}</dd>
          {subtitle && <dd className="col-span-2 pl-6 text-xs leading-5 text-muted">{subtitle}</dd>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-3">
          <dt className="flex items-center gap-2 font-medium">
            <VistaLogo className="size-4 shrink-0" />{t("compat.support")}
          </dt>
          <dd className="text-right font-mono font-semibold">{series}</dd>
          <dd className="col-span-2 pl-6 text-xs leading-5 text-muted">{t("compat.minimum", { minimum })}</dd>
        </div>
      </dl>
      <p className="pt-2 text-[13px] leading-[1.65] text-muted">{t(`compat.guidance.${status}`, { series })}</p>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {status === "newer" && (
          <Button asChild size="xs">
            <a href="https://github.com/Cloud370/landscape-vista" target="_blank" rel="noopener noreferrer">
              {t("compat.vista")} <ArrowUpRight className="size-3.5 text-muted" />
            </a>
          </Button>
        )}
        <Button asChild size="xs">
          <a href={LANDSCAPE_RELEASES_URL} target="_blank" rel="noopener noreferrer">
            {t("compat.releases")} <ArrowUpRight className="size-3.5 text-muted" />
          </a>
        </Button>
        {status === "outdated" && (
          <Button asChild size="xs">
            <a href={guide} target="_blank" rel="noopener noreferrer">
              {t("compat.guide")} <ArrowUpRight className="size-3.5 text-muted" />
            </a>
          </Button>
        )}
      </div>
    </ModalDialog>
  );
}

export function CompatibilityDetails({ notice }: { notice: CompatibilityNotice }) {
  const { t } = useTranslation();
  return (
    <VersionDialog notice={notice} trigger={
      <Button type="button" variant="link" size="xs" data-action="version-details">
        {t("compat.details")} <ChevronRight className="size-3" />
      </Button>
    } />
  );
}

function VersionDot({ status }: { status: RouterCompatibility }) {
  return <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${status === "outdated" ? "bg-warn" : "bg-accent"}`} />;
}

export function CompatibilityBanner({ notice, ref }: { notice: CompatibilityNotice; ref?: Ref<HTMLDivElement> }) {
  const { t } = useTranslation();
  return (
    <div
      ref={ref} data-slot="compatibility-banner" data-status={notice.status}
      className="sticky top-12 z-20 flex items-center gap-1 border-b border-hairline bg-surface py-1 pr-2 pl-3 text-xs sm:gap-2 md:pr-3 md:pl-4 xl:min-h-8.5 xl:py-0 xl:pr-4 xl:pl-5"
    >
      <VersionDot status={notice.status} />
      <p role="status" className="min-w-0 flex-1 pl-1 leading-[1.55] text-muted [overflow-wrap:anywhere] sm:flex-initial sm:pl-0">
        <span className="block font-medium text-ink sm:inline">{t("compat.current", { version: notice.version })}</span>{" "}
        {t(`compat.banner.${notice.status}`, { minimum, series })}
      </p>
      <CompatibilityDetails notice={notice} />
      <Tooltip content={t("compat.dismiss")}>
        <Button
          type="button" size="icon" variant="ghost" className="ml-auto xl:size-7" aria-label={t("compat.dismiss")}
          data-action="dismiss-version" onClick={notice.dismiss}
        >
          <X className="size-3.5" />
        </Button>
      </Tooltip>
    </div>
  );
}

export function VersionPill({ notice, compact = false }: { notice: CompatibilityNotice; compact?: boolean }) {
  const { t } = useTranslation();
  const label = t("compat.reopen", { version: notice.version });
  return (
    <VersionDialog notice={notice} triggerTooltip={compact ? label : undefined} trigger={
      <button
        type="button" data-slot="version-pill" data-status={notice.status}
        aria-label={label}
        onClick={(event) => event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover()}
        className={`flex h-6 max-w-24 shrink-0 cursor-pointer items-center gap-1.5 rounded-badge border border-hairline bg-surface px-1.5 font-mono text-[11px] text-muted outline-accent transition-colors hover:border-muted/40 hover:text-ink focus-visible:outline-2 ${compact ? "w-8 justify-center" : ""}`}
      >
        <VersionDot status={notice.status} />
        <span className={compact ? "sr-only" : "truncate"}>{notice.version}</span>
      </button>
    } />
  );
}
