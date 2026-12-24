import { ArrowDown, ArrowUp } from "lucide-react";
import { SelectMenu } from "@/components/ui/select-menu";
import { useTranslation } from "react-i18next";
import type { WanLinkSummary } from "@/lib/domain/overview";
import { cn, formatBitRateInline } from "@/lib/utils";

interface WanSelectorProps {
  links: WanLinkSummary[];
  selected: WanLinkSummary | null;
  onSelect: (id: string) => void;
}

function LinkStatus({ link }: { link: WanLinkSummary }) {
  const { t } = useTranslation();
  return (
    <span className={cn("size-1.5 shrink-0 rounded-full", link.state === "online" ? "bg-healthy" :
      link.state === "degraded" ? "bg-warn" : link.state === "offline" ? "bg-danger" : "bg-muted/60")}>
      <span className="sr-only">{t(`status.${link.state}`)}</span>
    </span>
  );
}

export function WanSelector({ links, selected, onSelect }: WanSelectorProps) {
  const { t } = useTranslation();
  if (links.length < 2) return null;
  return (
    <SelectMenu
      label={t("overview.filterWan")}
      value={selected?.id ?? "all"}
      onChange={onSelect}
      options={[
        { value: "all", label: t("overview.allWan") },
        ...links.map((link) => ({
          value: link.id,
          label: link.name,
          icon: <LinkStatus link={link} />,
          meta: t(`status.${link.role}`),
          description: (
            <>
              <span className="inline-flex items-center gap-1"><ArrowDown aria-label={t("overview.download")} className="size-3 text-download" />{formatBitRateInline(link.downloadBps)}</span>
              <span className="inline-flex items-center gap-1"><ArrowUp aria-label={t("overview.upload")} className="size-3 text-upload" />{formatBitRateInline(link.uploadBps)}</span>
            </>
          ),
        })),
      ]}
    />
  );
}
