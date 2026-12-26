import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { PageStateCard } from "@/components/ui/page-state";
import { WorkbenchBar } from "@/components/ui/workbench-bar";
import { CanvasSkeleton, LedgerSkeleton, Skeleton } from "@/components/ui/workbench-skeleton";
import { findRouteMatch } from "@/router/routes";
import { SectionPage } from "./SectionSubNav";
import { WorkspaceFrame } from "./WorkspaceFrame";

export function WorkspaceError() {
  const { t } = useTranslation();
  return <PageStateCard kind="error" description={t("common.errorDesc")}
    retryLabel={t("common.retry")} onRetry={() => window.location.reload()} />;
}

export function WorkspaceLoading() {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const { section, subRoute } = findRouteMatch(pathname);
  const label = t("common.loading");
  if (section.id === "system") {
    return (
      <SectionPage>
        <div data-slot="workspace-loading" role="status" aria-label={label} className="grid gap-4">
          {[0, 1, 2].map((card) => (
            <Card key={card} padding="md" className="grid gap-4">
              <Skeleton size="title" className="w-32" />
              <Skeleton size="field" className="w-full" />
            </Card>
          ))}
        </div>
      </SectionPage>
    );
  }
  const canvas = section.id === "overview" || subRoute?.id === "network-topology" || subRoute?.id === "insights-traffic";
  return (
    <WorkspaceFrame bar={<WorkbenchBar search={<Skeleton size="control" className="w-full max-w-56" />} />}>
      {canvas ? <CanvasSkeleton label={label} /> : <LedgerSkeleton label={label} />}
    </WorkspaceFrame>
  );
}
