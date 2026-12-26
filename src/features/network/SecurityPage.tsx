import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { PageStateCard } from "@/components/ui/page-state";
import type { VistaSectionMeta } from "@/router/routes";

const SecurityWorkbench = lazy(() =>
  import("./security/SecurityWorkbench").then((m) => ({ default: m.SecurityWorkbench })),
);

export function SecurityPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={
      <WorkspaceFrame section={section}>
        <PageStateCard kind="loading" description={t("networkSecurity.loading")} />
      </WorkspaceFrame>
    }>
      <SecurityWorkbench section={section} />
    </Suspense>
  );
}
