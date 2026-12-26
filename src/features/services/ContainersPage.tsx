import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import type { VistaSectionMeta } from "@/router/routes";

const ContainersWorkbench = lazy(() =>
  import("./containers/ContainersWorkbench").then((mod) => ({
    default: mod.ContainersWorkbench,
  })),
);

export function ContainersPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("containers.tabs.label")} state={{ kind: "loading", message: t("containers.loading") }} />
      </WorkspaceFrame>
    }>
      <ContainersWorkbench section={section} />
    </Suspense>
  );
}
