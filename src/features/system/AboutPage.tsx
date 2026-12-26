import { useTranslation } from "react-i18next";
import {
  AlertTriangle, ArrowUpRight, ArrowLeftRight, BookOpen, Boxes, ChartNoAxesCombined, CodeXml,
  Layers, Link2, MemoryStick, RefreshCw, Tags,
} from "lucide-react";
import { VistaLogo } from "@/components/icons/VistaLogo";
import { SectionPage } from "@/components/layout/SectionSubNav";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/workbench-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { Tooltip } from "@/components/ui/tooltip";
import {
  LANDSCAPE_DOCS_URL, LANDSCAPE_RELEASES_URL, MIN_SUPPORTED_LANDSCAPE_VERSION, SUPPORTED_LANDSCAPE_SERIES,
} from "@/lib/domain/compatibility";
import { cn } from "@/lib/utils";
import { CompatibilityBadge, CompatibilityDetails } from "./RouterCompatibility";
import { useRouterSystem } from "./useRouterSystemQuery";

const moduleIcons = {
  gateway: ArrowLeftRight,
  metric_persistent: ChartNoAxesCombined,
  mem_track: MemoryStick,
  container: Boxes,
};

const resources = [
  { id: "docs", href: LANDSCAPE_DOCS_URL, icon: BookOpen },
  { id: "releases", href: LANDSCAPE_RELEASES_URL, icon: Tags },
  { id: "api", href: "/api/docs", icon: CodeXml },
];

function ModulesCard() {
  const { t } = useTranslation();
  const { capabilities, version } = useRouterSystem();
  return (
    <Card padding="none" data-slot="router-modules">
      <CardHeader>
        <CardTitle icon={Layers}>
          <GuideHoverCard
            topic="systemCapabilitiesCompat"
            facts={[
              { label: t("about.version"), value: version ?? t("about.notReported") },
              ...(capabilities?.length ? [{
                label: t("about.modules"),
                kind: "tags" as const,
                chips: capabilities.map((id) => ({ text: t(`about.module.${id}`), tone: "accent" as const })),
              }] : []),
            ]}
          >
            {t("about.modules")}
          </GuideHoverCard>
        </CardTitle>
      </CardHeader>
      {capabilities?.length ? (
        <dl className="divide-y divide-hairline px-4 py-1 text-[13px] sm:px-5">
          {capabilities.map((id) => {
            const Icon = moduleIcons[id];
            return (
              <KeyValueRow key={id} variant="status" label={
                <span className="flex items-center gap-2">
                  <Icon className="size-4 shrink-0 text-muted" strokeWidth={1.6} aria-hidden="true" />
                  {t(`about.module.${id}`)}
                </span>
              }>
                <Badge variant="neutral" size="sm">{t("about.builtIn")}</Badge>
              </KeyValueRow>
            );
          })}
        </dl>
      ) : capabilities === undefined ? (
        <div role="status" aria-label={t("about.loading")} className="grid gap-4 px-4 py-5 sm:px-5">
          <Skeleton size="text" className="w-32" />
          <Skeleton size="text" className="w-24" />
          <Skeleton size="text" className="w-28" />
        </div>
      ) : (
        <p className="p-4 text-[13px] leading-5 text-muted">
          {capabilities === null ? t("about.modulesUnknown") : t("about.noModules")}
        </p>
      )}
    </Card>
  );
}

function ResourcesCard() {
  const { t } = useTranslation();
  return (
    <Card padding="none">
      <CardHeader>
        <CardTitle icon={Link2}>{t("about.resources")}</CardTitle>
      </CardHeader>
      <dl className="divide-y divide-hairline px-4 py-1 text-[13px] sm:px-5">
        {resources.map(({ id, href, icon: Icon }) => {
          const offline = __VISTA_MOCK__ && id === "api";
          return (
            <KeyValueRow key={id} label={
              <span className="flex items-center gap-2">
                <Icon className="size-4 shrink-0 text-muted" strokeWidth={1.6} aria-hidden="true" />
                {t(`about.links.${id}`)}
              </span>
            }>
              <a
                href={href} target="_blank" rel="noopener noreferrer"
                aria-disabled={offline || undefined}
                tabIndex={offline ? -1 : undefined}
                onClick={offline ? (event) => event.preventDefault() : undefined}
                onAuxClick={offline ? (event) => event.preventDefault() : undefined}
                className={cn(
                  "inline-flex items-center justify-end gap-1.5 rounded-control text-right outline-accent focus-visible:outline-2",
                  offline ? "cursor-default font-normal text-muted" : "text-accent hover:underline",
                )}
              >
                {t(offline ? "about.links.apiOffline" : `about.links.${id}Hint`)}
                {!offline ? <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" /> : null}
              </a>
            </KeyValueRow>
          );
        })}
      </dl>
    </Card>
  );
}

export function AboutPage() {
  const { t } = useTranslation();
  const { info, version, status, notice, isFetching, infoError, capabilitiesError, refresh } = useRouterSystem();
  const loading = info === undefined;
  const value = (text: string | null | undefined) => loading
    ? <Skeleton size="text" className="ml-auto w-24 max-w-full" />
    : text ?? t("about.notReported");
  return (
    <SectionPage>
      <Card padding="none" data-slot="router-info" data-status={status}>
        <CardHeader actions={
          <Tooltip content={t("about.refresh")}>
            <Button type="button" size="icon" variant="ghost" onClick={refresh} disabled={isFetching}
              aria-label={t("about.refresh")}>
              <RefreshCw className={`size-3.5 ${isFetching ? "motion-safe:animate-spin" : ""}`} strokeWidth={1.6} />
            </Button>
          </Tooltip>
        }>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <VistaLogo />{t("about.product")}
          </h2>
        </CardHeader>
        {infoError || capabilitiesError ? (
          <p role="status" className="flex items-start gap-2 border-b border-hairline bg-warn-soft px-4 py-2 text-xs text-warn sm:px-6">
            <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
            {t("about.refreshFailed")}
          </p>
        ) : null}
        <div aria-busy={loading} aria-label={loading ? t("about.loading") : undefined}
          className="grid divide-y divide-hairline lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <div className="min-w-0 px-4 py-1 sm:px-5 sm:py-2">
            <dl className="text-[13px]">
              <KeyValueRow label={t("about.version")} variant="status">
                {loading ? <Skeleton size="title" className="w-20" /> : (
                  <span data-slot="router-version" className="min-w-0 text-xl font-semibold tabular-nums">{value(version)}</span>
                )}
                {!loading && <CompatibilityBadge status={status} />}
              </KeyValueRow>
            </dl>
            <p className="pb-2 text-xs leading-5 text-muted">
              {t("about.baseline", { series: SUPPORTED_LANDSCAPE_SERIES, minimum: MIN_SUPPORTED_LANDSCAPE_VERSION })}
            </p>
            {notice && <div className="-ml-2.5"><CompatibilityDetails notice={notice} /></div>}
          </div>
          <dl className="min-w-0 divide-y divide-hairline px-4 py-1 text-[13px] sm:px-5 sm:py-2">
            <KeyValueRow label={t("about.hostname")}>{value(info?.hostname)}</KeyValueRow>
            <KeyValueRow label={t("about.system")}>{value(info?.system)}</KeyValueRow>
            <KeyValueRow label={t("about.kernel")} mono>{value(info?.kernel)}</KeyValueRow>
            <KeyValueRow label={t("about.architecture")} mono>{value(info?.architecture)}</KeyValueRow>
          </dl>
        </div>
      </Card>
      <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-2">
        <ModulesCard />
        <ResourcesCard />
      </div>
    </SectionPage>
  );
}
