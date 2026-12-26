import { useTranslation } from "react-i18next";
import {
  AlertTriangle, ArrowUpRight, ArrowLeftRight, BookOpen, Boxes, ChartNoAxesCombined, CodeXml,
  Layers, Link2, MemoryStick, RefreshCw, Tags,
} from "lucide-react";
import { VistaLogo } from "@/components/icons/VistaLogo";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { Tooltip } from "@/components/ui/tooltip";
import {
  LANDSCAPE_DOCS_URL, LANDSCAPE_RELEASES_URL, MIN_SUPPORTED_LANDSCAPE_VERSION, SUPPORTED_LANDSCAPE_SERIES,
} from "@/lib/domain/compatibility";
import { cn } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";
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
  const { capabilities } = useRouterSystem();
  return (
    <Card padding="none" data-slot="router-modules">
      <CardHeader>
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Layers className="size-4 text-muted" strokeWidth={1.6} />{t("about.modules")}
        </h2>
      </CardHeader>
      {capabilities?.length ? (
        <ul className="divide-y divide-hairline px-4 py-1 text-[13px]">
          {capabilities.map((id) => {
            const Icon = moduleIcons[id];
            return (
              <li key={id} className="flex items-center gap-2.5 py-2.5">
                <Icon className="size-4 shrink-0 text-muted" strokeWidth={1.6} />
                <span className="min-w-0 flex-1">{t(`about.module.${id}`)}</span>
                <Badge variant="neutral" size="sm">{t("about.builtIn")}</Badge>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="p-4 text-[13px] leading-5 text-muted">
          {capabilities === undefined ? t("about.loading") : capabilities === null ? t("about.modulesUnknown") : t("about.noModules")}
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
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Link2 className="size-4 text-muted" strokeWidth={1.6} />{t("about.resources")}
        </h2>
      </CardHeader>
      <ul className="divide-y divide-hairline px-4 py-1">
        {resources.map(({ id, href, icon: Icon }) => {
          const offline = __VISTA_MOCK__ && id === "api";
          return (
            <li key={id}>
              <a
                href={href} target="_blank" rel="noopener noreferrer"
                aria-disabled={offline || undefined}
                tabIndex={offline ? -1 : undefined}
                onClick={offline ? (event) => event.preventDefault() : undefined}
                onAuxClick={offline ? (event) => event.preventDefault() : undefined}
                className={cn(
                  "group -mx-2 flex items-center gap-2.5 rounded-control px-2 py-2 text-[13px] outline-accent transition-colors focus-visible:outline-2",
                  offline ? "cursor-default text-muted" : "hover:bg-surface-subtle",
                )}
              >
                <Icon className="size-4 shrink-0 text-muted" strokeWidth={1.6} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block font-medium", !offline && "group-hover:text-accent")}>{t(`about.links.${id}`)}</span>
                  <span className="block text-xs text-muted">{t(offline ? "about.links.apiOffline" : `about.links.${id}Hint`)}</span>
                </span>
                {!offline ? <ArrowUpRight className="size-3.5 shrink-0 text-hint group-hover:text-accent" /> : null}
              </a>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function AboutPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();
  const { info, version, status, notice, isFetching, infoError, capabilitiesError, refresh } = useRouterSystem();
  const loading = info === undefined;
  const missing = loading ? t("about.loading") : t("about.notReported");
  return (
    <div className="min-w-0">
      <SectionSubNav section={section} />
      <div className="mx-auto grid w-full max-w-[61rem] gap-3 p-3 sm:gap-4 sm:p-5 xl:p-6 2xl:pt-9">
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
          <div className="grid divide-y divide-hairline lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            <div className="flex min-w-0 flex-col justify-center gap-2 p-4 sm:p-6">
              <p className="text-xs text-muted">{t("about.version")}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span data-slot="router-version" className="min-w-0 text-[1.625rem] leading-8 font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]">
                  {version ?? missing}
                </span>
                {!loading && <CompatibilityBadge status={status} />}
              </div>
              <p className="text-[13px] leading-5 text-muted">
                {t("about.baseline", { series: SUPPORTED_LANDSCAPE_SERIES, minimum: MIN_SUPPORTED_LANDSCAPE_VERSION })}
              </p>
              {notice && <div className="-ml-2.5"><CompatibilityDetails notice={notice} /></div>}
            </div>
            <dl className="min-w-0 divide-y divide-hairline px-4 py-1 text-[13px] sm:px-6 sm:py-2">
              <KeyValueRow label={t("about.hostname")}>{info?.hostname ?? missing}</KeyValueRow>
              <KeyValueRow label={t("about.system")}>{info?.system ?? missing}</KeyValueRow>
              <KeyValueRow label={t("about.kernel")} mono>{info?.kernel ?? missing}</KeyValueRow>
              <KeyValueRow label={t("about.architecture")} mono>{info?.architecture ?? missing}</KeyValueRow>
            </dl>
          </div>
        </Card>
        <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-2">
          <ModulesCard />
          <ResourcesCard />
        </div>
      </div>
    </div>
  );
}
