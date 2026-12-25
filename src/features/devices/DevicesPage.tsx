import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { PageStateCard } from "@/components/ui/page-state";

const DevicesWorkbench = lazy(() =>
  import("./DevicesWorkbench").then((mod) => ({ default: mod.DevicesWorkbench })),
);

export function DevicesPage() {
  const { t } = useTranslation();

  return (
    <div className="min-w-0">
      <Suspense fallback={<PageStateCard kind="loading" description={t("devices.loading")} />}>
        <DevicesWorkbench />
      </Suspense>
    </div>
  );
}
