import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import type { VistaSectionMeta } from "@/router/routes";

const SecurityWorkbench = lazy(() =>
  import("./security/SecurityWorkbench").then((m) => ({ default: m.SecurityWorkbench })),
);

export function SecurityPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("nav.sub.networkSecurity")} state={{ kind: "loading", message: t("networkSecurity.loading") }} />
      </WorkspaceFrame>
    }>
      <SecurityWorkbench section={section} />
    </Suspense>
  );
}
