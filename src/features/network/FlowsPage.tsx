import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import type { VistaSectionMeta } from "@/router/routes";

const FlowsWorkbench = lazy(() =>
  import("./flows/FlowsWorkbench").then((mod) => ({ default: mod.FlowsWorkbench })),
);

export function FlowsPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={(
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("networkFlows.title")} state={{ kind: "loading", message: t("networkFlows.loading") }} />
      </WorkspaceFrame>
    )}>
      <FlowsWorkbench section={section} />
    </Suspense>
  );
}
