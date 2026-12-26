import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";

const DevicesWorkbench = lazy(() =>
  import("./DevicesWorkbench").then((mod) => ({ default: mod.DevicesWorkbench })),
);

export function DevicesPage() {
  const { t } = useTranslation();

  return (
    <div className="min-w-0">
      <Suspense fallback={
        <WorkspaceFrame>
          <LedgerFrame label={t("devices.presetsLabel")} state={{ kind: "loading", message: t("devices.loading") }} />
        </WorkspaceFrame>
      }>
        <DevicesWorkbench />
      </Suspense>
    </div>
  );
}
