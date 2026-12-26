import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { CellTextList } from "@/components/ui/cells/cell-overflow";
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
  const label = mode === "https" ? t("networkDns.upstreams.protocolDoh")
    : mode === "tls" ? t("networkDns.upstreams.protocolDot")
    : mode === "quic" ? t("networkDns.upstreams.protocolDoq")
    : t("networkDns.upstreams.protocolPlain");
  return (
    <span data-slot="dns-protocol-pill" data-protocol={mode} className="font-mono text-xs font-medium text-muted">
      {label}
    </span>
  );
}

export function DnsRuleActionCell({ mark, filter }: { mark: DnsFlowMark; filter: DnsFilterKind }) {
  const { t } = useTranslation();
  const action = mark.action.t;
  return (
    <div className="min-w-0 leading-tight">
      <div className={cn("truncate font-medium", action === "drop" && "text-dns-block")}>
        {t(action === "keep_going" ? "networkDns.probe.markKeepGoing"
          : action === "direct" ? "networkDns.probe.markDirect"
          : action === "drop" ? "networkDns.probe.markDrop"
          : "networkDns.probe.markRedirect", { id: mark.flow_id })}
      </div>
      <div className={cn("truncate", filter === "unfilter" ? "text-muted" : "font-medium text-warn")}>
        {t(filter === "unfilter" ? "networkDns.pipeline.filterUnfilter"
          : filter === "only_ipv4" ? "networkDns.pipeline.filterIpv4" : "networkDns.pipeline.filterIpv6")}
      </div>
    </div>
  );
}

function formatSource(t: TFunction, source: DnsRuleSource) {
  const desc = describeRuleSource(source);
  const prefix = t(desc.kind === "geo" ? "networkDns.pipeline.geoPrefix"
    : desc.kind === "full" ? "networkDns.pipeline.fullPrefix"
    : desc.kind === "domain" ? "networkDns.pipeline.domainPrefix"
    : desc.kind === "regex" ? "networkDns.pipeline.regexPrefix" : "networkDns.pipeline.plainPrefix");
  const suffix = desc.attribute ? `@${desc.attribute}` : "";
  const inverse = desc.inverse ? t("networkDns.pipeline.inversePrefix") : "";
  return { ...desc, prefix, suffix, fullText: `${inverse}${prefix}${desc.value}${suffix}` };
}

export function DnsSourcesCell({ sources, empty }: { sources: readonly DnsRuleSource[]; empty: string }) {
  const { t } = useTranslation();
  const formatted = sources.map((source) => formatSource(t, source));
  const names = formatted.map(({ fullText }) => fullText);
  return (
    <CellTextList
      values={names}
      detailValues={formatted.some(({ sourceName }) => sourceName)
        ? formatted.map(({ fullText, sourceName }) => sourceName ? `${fullText} (${sourceName})` : fullText)
        : undefined}
      limit={2}
      lines={1}
      empty={empty}
    />
  );
}

export function SourceChip({ source }: { source: DnsRuleSource }) {
  const { t } = useTranslation();
  const desc = formatSource(t, source);
  const { prefix, suffix, fullText } = desc;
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
