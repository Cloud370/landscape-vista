import { ShieldBan } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  describeRuleSource,
  type DnsFilterKind,
  type DnsFlowMark,
  type DnsRuleSource,
  type DnsUpstreamModeKind,
} from "./dns-workbench-model";

export function ProtocolPill({ mode }: { mode: DnsUpstreamModeKind }) {
  const { t } = useTranslation();
  const label =
    mode === "https"
      ? t("networkDns.upstreams.protocolDoh")
      : mode === "tls"
        ? t("networkDns.upstreams.protocolDot")
        : mode === "quic"
          ? t("networkDns.upstreams.protocolDoq")
          : t("networkDns.upstreams.protocolPlain");

  return (
    <span
      data-slot="dns-protocol-pill"
      data-protocol={mode}
      className={cn(
        "inline-flex shrink-0 items-center rounded-badge border px-1.5 py-0.5 font-mono text-[0.6875rem] leading-none font-semibold whitespace-nowrap",
        mode === "https" && "border-accent/25 bg-accent-soft text-accent",
        mode === "tls" && "border-cache/25 bg-healthy-soft text-cache",
        mode === "quic" && "border-upload/25 bg-surface-subtle text-upload",
        mode === "plaintext" && "border-hairline bg-surface-subtle text-muted",
      )}
    >
      {label}
    </span>
  );
}

export function FilterBadge({ filter }: { filter: DnsFilterKind }) {
  const { t } = useTranslation();
  if (filter === "unfilter") return null;
  const label =
    filter === "only_ipv4"
      ? t("networkDns.pipeline.filterIpv4")
      : t("networkDns.pipeline.filterIpv6");

  return (
    <span
      data-slot="dns-filter-badge"
      className="inline-flex shrink-0 items-center rounded-badge border border-warn/25 bg-warn-soft px-1.5 py-0.5 text-[0.6875rem] leading-tight font-medium whitespace-nowrap text-warn"
    >
      {label}
    </span>
  );
}

export function RuleMarkBadge({ mark }: { mark: DnsFlowMark }) {
  const { t } = useTranslation();
  const action = mark.action.t;
  if (action === "keep_going") return null;

  if (action === "drop") {
    return (
      <span
        data-slot="dns-mark-badge"
        className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-dns-block/25 bg-dns-block/10 px-1.5 py-0.5 text-[0.6875rem] leading-tight font-medium whitespace-nowrap text-dns-block"
      >
        <ShieldBan className="size-3 shrink-0" strokeWidth={1.9} aria-hidden="true" />
        <span>{t("networkDns.probe.markDrop")}</span>
      </span>
    );
  }

  if (action === "redirect") {
    return (
      <span
        data-slot="dns-mark-badge"
        className="inline-flex shrink-0 items-center rounded-badge border border-accent/25 bg-accent-soft px-1.5 py-0.5 font-mono text-[0.6875rem] leading-tight font-medium whitespace-nowrap text-accent"
      >
        {t("networkDns.probe.markRedirect", { id: mark.flow_id })}
      </span>
    );
  }

  return (
    <span
      data-slot="dns-mark-badge"
      className="inline-flex shrink-0 items-center rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-tight font-medium whitespace-nowrap text-muted"
    >
      {t("networkDns.probe.markDirect")}
    </span>
  );
}

export function SourceChip({ source }: { source: DnsRuleSource }) {
  const { t } = useTranslation();
  const desc = describeRuleSource(source);

  const prefix =
    desc.kind === "geo"
      ? t("networkDns.pipeline.geoPrefix")
      : desc.kind === "full"
        ? t("networkDns.pipeline.fullPrefix")
        : desc.kind === "domain"
          ? t("networkDns.pipeline.domainPrefix")
          : desc.kind === "regex"
            ? t("networkDns.pipeline.regexPrefix")
            : t("networkDns.pipeline.plainPrefix");

  const suffix = desc.attribute ? `@${desc.attribute}` : "";
  const fullText = `${desc.inverse ? t("networkDns.pipeline.inversePrefix") : ""}${prefix}${desc.value}${suffix}`;
  const tooltip = desc.sourceName ? `${desc.sourceName} · ${fullText}` : fullText;

  return (
    <Tooltip content={tooltip}>
      <span
        data-slot="dns-source-chip"
        className={cn(
          "inline-flex max-w-[16rem] items-center gap-0.5 rounded-badge border px-1.5 py-0.5 font-mono text-[0.6875rem] leading-tight",
          desc.kind === "geo"
            ? "border-accent/20 bg-accent-soft/60 text-accent"
            : "border-hairline bg-surface-subtle/80 text-ink",
        )}
      >
        {desc.inverse ? (
          <span className="shrink-0 font-sans font-semibold text-warn">
            {t("networkDns.pipeline.inversePrefix")}
          </span>
        ) : null}
        <span className="shrink-0 opacity-70">{prefix}</span>
        <span className="min-w-0 truncate font-medium">
          {`${desc.value}${suffix}`}
        </span>
      </span>
    </Tooltip>
  );
}

export function CatchAllChip() {
  const { t } = useTranslation();
  return (
    <span
      data-slot="dns-source-chip"
      className="inline-flex shrink-0 items-center rounded-badge border border-dashed border-accent/35 bg-accent-soft/45 px-2 py-0.5 text-[0.6875rem] leading-tight font-medium whitespace-nowrap text-accent"
    >
      {t("networkDns.pipeline.catchAllChip")}
    </span>
  );
}
