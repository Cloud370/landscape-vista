import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import { PageStateCard } from "@/components/ui/page-state";
import type { VistaSectionMeta } from "@/router/routes";

const DnsWorkbench = lazy(() =>
  import("./dns/DnsWorkbench").then((mod) => ({ default: mod.DnsWorkbench })),
);

export function DnsPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();

  return (
    <div className="min-w-0">
      <SectionSubNav section={section} />
      <Suspense fallback={<PageStateCard kind="loading" description={t("networkDns.loading")} />}>
        <DnsWorkbench />
      </Suspense>
    </div>
  );
}
