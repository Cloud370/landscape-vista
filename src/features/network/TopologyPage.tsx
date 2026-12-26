import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { PageStateCard } from "@/components/ui/page-state";
import type { VistaSectionMeta } from "@/router/routes";

const TopologyWorkbench = lazy(() =>
  import("./topology/TopologyWorkbench").then((mod) => ({ default: mod.TopologyWorkbench })),
);

export function TopologyPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={
      <WorkspaceFrame section={section}>
        <PageStateCard kind="loading" description={t("networkTopology.loading")} />
      </WorkspaceFrame>
    }>
      <TopologyWorkbench section={section} />
    </Suspense>
  );
}
