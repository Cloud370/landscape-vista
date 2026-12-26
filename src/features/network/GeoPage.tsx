import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import type { VistaSectionMeta } from "@/router/routes";

const GeoWorkbench = lazy(() =>
  import("./geo/GeoWorkbench").then((mod) => ({ default: mod.GeoWorkbench })),
);

export function GeoPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("nav.sub.networkGeo")} state={{ kind: "loading", message: t("geo.loading") }} />
      </WorkspaceFrame>
    }>
      <GeoWorkbench section={section} />
    </Suspense>
  );
}
