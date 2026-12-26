import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import type { VistaSectionMeta } from "@/router/routes";

const DnsLogsWorkbench = lazy(() =>
  import("./dns/DnsLogsWorkbench").then((m) => ({ default: m.DnsLogsWorkbench })),
);

export function DnsLogsPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("common.loading")} state={{ kind: "loading", message: t("common.loading") }} />
      </WorkspaceFrame>
    }>
      <DnsLogsWorkbench section={section} />
    </Suspense>
  );
}
