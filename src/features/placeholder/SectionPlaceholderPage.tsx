import { useTranslation } from "react-i18next";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import type { VistaSectionMeta, VistaSubRouteMeta } from "@/router/routes";

export function SectionPlaceholderPage({
  section,
  activeSubRoute,
}: {
  section: VistaSectionMeta;
  activeSubRoute?: VistaSubRouteMeta;
}) {
  const { t } = useTranslation();
  const { capabilities } = useRouterSystem();

  const Icon = activeSubRoute ? activeSubRoute.icon : section.icon;
  const titleKey = activeSubRoute ? activeSubRoute.labelKey : section.labelKey;
  const descriptionKey = activeSubRoute ? activeSubRoute.descriptionKey : section.descriptionKey;
  const capability = activeSubRoute?.capability ?? section.capability;

  return (
    <div className="min-w-0">
      <SectionSubNav section={section} />
      <div className="mx-auto w-full max-w-[1440px] p-4 xl:p-6">
        <Card padding="none">
          <CardHeader
            actions={
              <Badge variant="neutral" size="sm">
                {t("placeholder.statusPlanned")}
              </Badge>
            }
          >
            <div className="flex min-w-0 items-center gap-2">
              <Icon className="size-4 shrink-0 text-accent" strokeWidth={1.7} />
              <h2 className="truncate text-sm font-semibold text-ink">{t(titleKey)}</h2>
            </div>
          </CardHeader>

          <div className="space-y-3 p-4">
            <p className="max-w-2xl text-sm leading-relaxed text-muted">{t(descriptionKey)}</p>
            {capability && capabilities && !capabilities.includes(capability) ? (
              <p className="text-xs leading-relaxed text-muted">
                {t(`placeholder.capabilities.${capability}`)}
              </p>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  );
}
