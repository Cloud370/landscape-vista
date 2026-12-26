import { useMemo, type FormEvent } from "react";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  Radar,
  Search,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import {
  resolveVerdictEgress,
  type FlowDeviceContext,
  type FlowLane,
  type FlowMatchResponse,
  type FlowVerdictResponse,
  type SingleVerdict,
} from "./flows-workbench-model";

export type ProbeEntryMode = "source" | "flow";
export type ProbeProtocolOption = "any" | "tcp" | "udp" | "icmp";

export interface FlowProbeState {
  status: "idle" | "loading" | "invalid_ip" | "invalid_port" | "error" | "done";
  entryFlowId: number | null;
  flowMatch: FlowMatchResponse | null;
  verdict: FlowVerdictResponse | null;
  checkedCache?: { ipv4: boolean; ipv6: boolean };
}

interface VerdictProbeBarProps {
  lanes: readonly FlowLane[];
  devices: readonly FlowDeviceContext[];
  entryMode: ProbeEntryMode;
  selectedDeviceId: string;
  customSource: string;
  selectedFlowId: number;
  dstIpInput: string;
  dstPortInput: string;
  protocol: ProbeProtocolOption;
  probe: FlowProbeState;
  onChangeEntryMode: (mode: ProbeEntryMode) => void;
  onChangeDeviceId: (id: string) => void;
  onChangeCustomSource: (value: string) => void;
  onChangeFlowId: (flowId: number) => void;
  onChangeDstIp: (value: string) => void;
  onChangeDstPort: (value: string) => void;
  onChangeProtocol: (proto: ProbeProtocolOption) => void;
  onSubmitProbe: (overrides?: {
    dstIp?: string;
    dstPort?: string;
    protocol?: ProbeProtocolOption;
    flowId?: number;
    entryMode?: ProbeEntryMode;
  }) => void;
  onClearProbe: () => void;
}

const SAMPLE_PROBES: readonly {
  label: string;
  dstIp: string;
  dstPort: string;
  protocol: ProbeProtocolOption;
}[] = [
  { label: "203.0.113.27:443", dstIp: "203.0.113.27", dstPort: "443", protocol: "tcp" },
  { label: "198.51.100.44:443", dstIp: "198.51.100.44", dstPort: "443", protocol: "tcp" },
  { label: "203.0.113.70:22", dstIp: "203.0.113.70", dstPort: "22", protocol: "tcp" },
];

export function VerdictProbeBar({
  lanes,
  devices,
  entryMode,
  selectedDeviceId,
  customSource,
  selectedFlowId,
  dstIpInput,
  dstPortInput,
  protocol,
  probe,
  onChangeEntryMode,
  onChangeDeviceId,
  onChangeCustomSource,
  onChangeFlowId,
  onChangeDstIp,
  onChangeDstPort,
  onChangeProtocol,
  onSubmitProbe,
  onClearProbe,
}: VerdictProbeBarProps) {
  const { t } = useTranslation();

  const entryModeOptions = useMemo<SegmentedOption<ProbeEntryMode>[]>(
    () => [
      { value: "source", label: t("networkFlows.probe.modeSource") },
      { value: "flow", label: t("networkFlows.probe.modeFlow") },
    ],
    [t],
  );

  const protoOptions = useMemo<SegmentedOption<ProbeProtocolOption>[]>(
    () => [
      { value: "any", label: t("networkFlows.probe.protoAny") },
      { value: "tcp", label: t("networkFlows.probe.protoTcp") },
      { value: "udp", label: t("networkFlows.probe.protoUdp") },
      { value: "icmp", label: t("networkFlows.probe.protoIcmp") },
    ],
    [t],
  );

  const flowOptions = useMemo(
    () =>
      lanes.map((lane) => ({
        value: String(lane.flowId),
        label:
          lane.flowId === 0
            ? t("networkFlows.lanes.defaultFlowName")
            : `#${lane.flowId} · ${lane.flow?.name?.trim() || lane.flow?.remark.trim() || t("networkFlows.lanes.customFlowFallback", { id: lane.flowId })}`,
      })),
    [lanes, t],
  );

  const deviceOptions = useMemo(
    () => [
      {
        value: "__custom__",
        label: t("networkFlows.probe.deviceCustom"),
      },
      ...devices.map((dev) => ({
        value: dev.id,
        label: dev.name,
        meta: dev.ipv4 ?? dev.mac,
      })),
    ],
    [devices, t],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmitProbe();
  };

  const formatSourceLabel = (src?: string) => {
    if (src === "ipv4") return t("networkFlows.probe.sourceIpv4");
    if (src === "ipv6") return t("networkFlows.probe.sourceIpv6");
    if (src === "mac") return t("networkFlows.probe.sourceMac");
    return t("networkFlows.probe.sourceDefault");
  };

  const renderMarkBadge = (verdict: SingleVerdict) => {
    const action = verdict.effective_mark.action.t;
    if (action === "drop") {
      return (
        <span className="inline-flex items-center gap-1 rounded-badge border border-dns-block/30 bg-dns-block/10 px-1.5 py-0.5 text-[0.6875rem] font-medium text-dns-block">
          <Ban className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          <span>{t("networkFlows.lanes.markDrop")}</span>
        </span>
      );
    }
    if (action === "redirect") {
      return (
        <Badge variant="accent" size="sm">
          {t("networkFlows.lanes.markRedirect", { id: verdict.effective_mark.flow_id })}
        </Badge>
      );
    }
    if (action === "direct") {
      return (
        <Badge variant="neutral" size="sm">
          {t("networkFlows.lanes.markDirect")}
        </Badge>
      );
    }
    return (
      <Badge variant="neutral" size="sm">
        {t("networkFlows.lanes.markKeepGoing")}
      </Badge>
    );
  };

  const renderRuleSource = (verdict: SingleVerdict) => {
    const priority =
      verdict.effective_rule_source === "ip_rule"
        ? verdict.ip_rule_match?.priority ?? null
        : verdict.effective_rule_source === "dns_rule"
          ? verdict.dns_rule_match?.priority ?? null
          : null;

    const sourceLabel =
      verdict.effective_rule_source === "ip_rule"
        ? t("networkFlows.probe.ruleSourceIp")
        : verdict.effective_rule_source === "dns_rule"
          ? t("networkFlows.probe.ruleSourceDns")
          : t("networkFlows.probe.ruleSourceDefault");

    return (
      <span className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] text-muted">
        <span>{sourceLabel}</span>
        {priority !== null ? (
          <span className="font-mono font-medium text-ink">
            {t("networkFlows.probe.priorityTag", { priority })}
          </span>
        ) : null}
      </span>
    );
  };

  const renderEgress = (verdict: SingleVerdict) => {
    const egress = resolveVerdictEgress(verdict);
    if (egress.kind === "lan") {
      const iface = egress.route.iface_name ?? `if#${egress.route.ifindex}`;
      return <span className="text-ink">{t(egress.route.kind === "local_host"
        ? "networkFlows.probe.egressLocal" : "networkFlows.probe.egressLan", { iface })}</span>;
    }
    if (egress.kind === "drop") return <span className="text-dns-block">{t("networkFlows.probe.egressNone")}</span>;
    if (egress.kind === "unknown") return <span className="text-muted">{t("networkFlows.probe.egressUnknown")}</span>;
    if (egress.kind === "selected") return <strong className="font-mono">{egress.target.iface_name ?? `if#${egress.target.ifindex}`}</strong>;
    return (
      <span className="min-w-0 text-muted" data-slot="verdict-undetermined-target">
        {t("networkFlows.probe.noDeterministicTarget")}
        <span className="ml-1 font-mono [overflow-wrap:anywhere]">
          {egress.candidates.map((candidate) => candidate.iface_name ?? `if#${candidate.ifindex}`).join(" · ")}
        </span>
      </span>
    );
  };

  const renderCache = (item: SingleVerdict, family: "ipv4" | "ipv6") => {
    if (!probe.checkedCache?.[family]) return <span className="text-muted">{t("networkFlows.probe.cacheUnchecked")}</span>;
    if (!item.cache) return <span className="text-muted">{t(item.cache_consistent
      ? (item.has_cache ? "networkFlows.probe.cacheHit" : "networkFlows.probe.cacheMiss")
      : "networkFlows.probe.cacheDrift")}</span>;
    const entries = item.cache.entries;
    const truncated = item.cache.total_entries > entries.length;
    return (
      <span data-slot="verdict-cache-layers" className="flex flex-wrap gap-x-2 text-muted">
        {([["l1", "L1"], ["l2", "L2"], ["wan_pin", "WanPin"]] as const).map(([layer, label]) => {
          const matches = entries.filter((entry) => entry.layer === layer);
          const consistent = layer === "wan_pin" || matches.every((entry) => entry.consistent);
          return <span key={layer} className={consistent ? undefined : "text-warn"}>{label} {matches.length}{truncated ? "+" : ""}</span>;
        })}
        {!item.cache_consistent ? <span className="text-warn">{t("networkFlows.probe.cacheDrift")}</span> : null}
      </span>
    );
  };

  const hasResultStrip = probe.status !== "idle";

  return (
    <details
      data-slot="flow-verdict-probe-bar"
      className="border-b border-hairline bg-surface-subtle/35 px-4 py-2.5 sm:px-5 lg:px-6"
    >
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-2 text-xs font-medium text-ink outline-accent focus-visible:outline-2">
        <Radar className="size-3.5 text-accent" aria-hidden="true" />
        {t("networkFlows.probe.label")}
        <ChevronDown className="ml-auto size-3.5 text-muted" aria-hidden="true" />
      </summary>
      <form onSubmit={handleSubmit} className="mt-2 flex flex-wrap items-center gap-2">
        {/* Entry mode toggle */}
        <SegmentedControl
          ariaLabel={t("networkFlows.probe.modeLabel")}
          options={entryModeOptions}
          value={entryMode}
          onChange={onChangeEntryMode}
        />

        {/* Source device / custom IP-MAC OR Flow picker */}
        {entryMode === "source" ? (
          <>
            <SelectMenu
              searchable
              label={t("networkFlows.probe.deviceLabel")}
              value={selectedDeviceId}
              options={deviceOptions}
              onChange={onChangeDeviceId}
            />
            {selectedDeviceId === "__custom__" ? (
              <input
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={customSource}
                onChange={(e) => onChangeCustomSource(e.target.value)}
                placeholder={t("networkFlows.probe.sourceInputPlaceholder")}
                aria-label={t("networkFlows.probe.deviceCustom")}
                className="h-8 min-w-[10.5rem] flex-1 rounded-control border border-hairline bg-surface px-2.5 font-mono text-base text-ink shadow-card outline-none transition-colors placeholder:font-sans placeholder:text-xs placeholder:text-hint hover:border-muted/40 focus:border-accent focus:ring-2 focus:ring-accent/15 sm:max-w-[14rem] md:text-xs"
              />
            ) : null}
          </>
        ) : (
          <SelectMenu
            label={t("networkFlows.probe.flowLabel")}
            value={String(selectedFlowId)}
            options={flowOptions}
            onChange={(val) => onChangeFlowId(Number(val))}
          />
        )}

        {/* Destination IP(s) */}
        <div className="relative min-w-[11rem] flex-1 sm:max-w-[16rem]">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-hint"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <input
            id="flow-probe-dst-ip"
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={dstIpInput}
            onChange={(e) => onChangeDstIp(e.target.value)}
            placeholder={t("networkFlows.probe.dstIpPlaceholder")}
            aria-label={t("networkFlows.probe.dstIpLabel")}
            className="h-8 w-full min-w-0 rounded-control border border-hairline bg-surface pr-2.5 pl-8 font-mono text-base text-ink shadow-card outline-none transition-colors placeholder:font-sans placeholder:text-xs placeholder:text-hint hover:border-muted/40 focus:border-accent focus:ring-2 focus:ring-accent/15 md:text-xs"
          />
        </div>

        {/* Optional Port */}
        <input
          type="text"
          inputMode="numeric"
          value={dstPortInput}
          onChange={(e) => onChangeDstPort(e.target.value)}
          placeholder={t("networkFlows.probe.dstPortPlaceholder")}
          aria-label={t("networkFlows.probe.dstPortPlaceholder")}
          className="h-8 w-[4.5rem] shrink-0 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink shadow-card outline-none transition-colors placeholder:font-sans placeholder:text-xs placeholder:text-hint hover:border-muted/40 focus:border-accent focus:ring-2 focus:ring-accent/15 md:text-xs"
        />

        {/* Protocol */}
        <SegmentedControl
          ariaLabel={t("networkFlows.probe.protocolLabel")}
          options={protoOptions}
          value={protocol}
          onChange={onChangeProtocol}
        />

        <Button
          type="submit"
          variant="primary"
          size="xs"
          data-action="run-flow-verdict"
          disabled={probe.status === "loading"}
        >
          <span>
            {t(probe.status === "loading" ? "networkFlows.probe.running" : "networkFlows.probe.run")}
          </span>
        </Button>

        {/* Quick Sample Pills on wide screens */}
        <div className="hidden min-w-0 items-center gap-1 2xl:ml-auto 2xl:flex">
          <span className="text-[0.6875rem] text-hint">{t("networkFlows.probe.samples")}</span>
          {SAMPLE_PROBES.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                onChangeDstIp(sample.dstIp);
                onChangeDstPort(sample.dstPort);
                onChangeProtocol(sample.protocol);
                onSubmitProbe({
                  dstIp: sample.dstIp,
                  dstPort: sample.dstPort,
                  protocol: sample.protocol,
                });
              }}
              className="cursor-pointer rounded-badge border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted transition-colors hover:border-accent/40 hover:bg-accent-soft/50 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              {sample.label}
            </button>
          ))}
        </div>
      </form>

      {/* Honest Verdict Result Banner */}
      {hasResultStrip ? (
        <div
          data-slot="flow-verdict-banner"
          aria-live="polite"
          className="mt-2 space-y-2 rounded-control border border-hairline bg-surface px-3 py-2 text-xs tabular-nums"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">
              {probe.status === "loading" ? (
                <span className="text-muted">{t("networkFlows.probe.running")}</span>
              ) : probe.status === "invalid_ip" ? (
                <span className="text-warn">{t("networkFlows.probe.invalidDstIp")}</span>
              ) : probe.status === "invalid_port" ? (
                <span className="text-warn">{t("networkFlows.probe.invalidPort")}</span>
              ) : probe.status === "error" ? (
                <span className="text-danger">{t("networkFlows.probe.failed")}</span>
              ) : (
                <>
                  <CheckCircle2
                    className="size-3.5 shrink-0 text-accent"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-muted">
                    {t("networkFlows.probe.entryResolved")}
                  </span>
                  {probe.flowMatch ? (
                    <>
                      <Badge variant="accent" size="sm">
                        {t("networkFlows.probe.entryV4", { id: probe.flowMatch.effective_flow_id_v4 })}
                        <span aria-hidden="true">·</span>
                        <span>{formatSourceLabel(probe.flowMatch.effective_flow_source_v4)}</span>
                      </Badge>
                      {probe.verdict?.verdicts.some((item) => item.dst_ip.includes(":")) ? (
                        <Badge variant="neutral" size="sm">
                          {t("networkFlows.probe.entryV6", { id: probe.flowMatch.effective_flow_id_v6 })}
                          <span aria-hidden="true">·</span>
                          <span>{formatSourceLabel(probe.flowMatch.effective_flow_source_v6)}</span>
                        </Badge>
                      ) : null}
                    </>
                  ) : (
                    <Badge variant="accent" size="sm">
                      {`Flow #${probe.entryFlowId ?? 0}`}
                    </Badge>
                  )}
                  <span className="text-[0.6875rem] text-hint">
                    {t("networkFlows.probe.noRuleUuidNote")}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onClearProbe}
              aria-label={t("networkFlows.probe.clear")}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-badge px-1.5 py-0.5 text-[0.6875rem] text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="size-3" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.probe.clear")}</span>
            </button>
          </div>

          {probe.status === "done" && probe.verdict && probe.verdict.verdicts.length > 0 ? (
            <div className="space-y-2 border-t border-hairline pt-1.5">
              {(["ipv4", "ipv6"] as const).map((family) => {
                const rows = probe.verdict?.verdicts.filter((item) => item.dst_ip.includes(":") === (family === "ipv6")) ?? [];
                if (!rows.length) return null;
                return (
                  <section key={family} data-family={family} className="divide-y divide-hairline">
                    <h3 className="py-1 font-mono text-muted">{family === "ipv4" ? "IPv4" : "IPv6"}</h3>
                    {rows.map((item) => (
                      <div key={item.dst_ip} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 py-1.5">
                        <strong className="font-mono font-semibold text-ink [overflow-wrap:anywhere]">{item.dst_ip}</strong>
                        <ArrowRight className="size-3 shrink-0 text-muted" aria-hidden="true" />
                        {item.lan_route ? null : <>{renderRuleSource(item)}{renderMarkBadge(item)}</>}
                        {renderEgress(item)}
                        <span className="w-full text-[0.6875rem]">{renderCache(item, family)}</span>
                      </div>
                    ))}
                  </section>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </details>
  );
}
