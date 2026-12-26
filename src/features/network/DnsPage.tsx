import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import type { VistaSectionMeta } from "@/router/routes";

const DnsWorkbench = lazy(() =>
  import("./dns/DnsWorkbench").then((mod) => ({ default: mod.DnsWorkbench })),
);

export function DnsPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <Suspense fallback={(
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("networkDns.title")} state={{ kind: "loading", message: t("networkDns.loading") }} />
      </WorkspaceFrame>
    )}>
      <DnsWorkbench section={section} />
    </Suspense>
  );
}
