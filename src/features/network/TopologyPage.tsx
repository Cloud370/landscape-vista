import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import type { VistaSectionMeta } from "@/router/routes";

const TopologyWorkbench = lazy(() =>
  import("./topology/TopologyWorkbench").then((mod) => ({ default: mod.TopologyWorkbench })),
);

export function TopologyPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("nav.sub.networkTopology")} state={{ kind: "loading", message: t("networkTopology.loading") }} />
      </WorkspaceFrame>
    }>
      <TopologyWorkbench section={section} />
    </Suspense>
  );
}
