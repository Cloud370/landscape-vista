import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import { Card } from "@/components/ui/card";
import type { VistaSectionMeta } from "@/router/routes";

const TrafficInsightsWorkbench = lazy(() =>
  import("./TrafficInsightsWorkbench").then((mod) => ({ default: mod.TrafficInsightsWorkbench })),
);

export function TrafficInsightsPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <div className="min-w-0">
      <SectionSubNav section={section} />
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-[110rem] px-4 py-6 sm:px-6 lg:px-7">
            <Card>
              <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
            </Card>
          </div>
        }
      >
        <TrafficInsightsWorkbench />
      </Suspense>
    </div>
  );
}
