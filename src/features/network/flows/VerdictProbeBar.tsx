import { useMemo, type FormEvent } from "react";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Eye,
  Radar,
  Search,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type {
  FlowDeviceContext,
  FlowLane,
  FlowMatchResponse,
  FlowVerdictResponse,
  SingleVerdict,
} from "./flows-workbench-model";

export type ProbeEntryMode = "source" | "flow";
export type ProbeProtocolOption = "any" | "tcp" | "udp" | "icmp";

export interface FlowProbeState {
  status: "idle" | "loading" | "invalid_ip" | "invalid_port" | "error" | "done";
  entryFlowId: number | null;
  flowMatch: FlowMatchResponse | null;
  verdict: FlowVerdictResponse | null;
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
    if (verdict.lan_route?.iface_name) {
      return (
        <span className="rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink">
          {t("networkFlows.probe.egressLan", { iface: verdict.lan_route.iface_name })}
        </span>
      );
    }
    const egress = verdict.egress;
    if (!egress || egress.candidates.length === 0 || verdict.effective_mark.action.t === "drop") {
      return (
        <span className="inline-flex items-center gap-1 rounded-badge border border-danger/30 bg-danger-soft px-1.5 py-0.5 text-[0.6875rem] font-medium text-danger">
          <Ban className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          <span>{t("networkFlows.probe.egressNone")}</span>
        </span>
      );
    }

    const picked = egress.selected_target ?? egress.candidates[0];
    const modeLabel =
      egress.balance_mode.t === "failover"
        ? t("networkFlows.lanes.balanceFailover")
        : egress.balance_mode.t === "five_tuple"
          ? t("networkFlows.lanes.balanceFiveTuple")
          : t("networkFlows.lanes.balanceDstIp");
    const pct = picked ? Math.round(picked.weight_bps / 100) : null;

    return (
      <span className="inline-flex items-center gap-1.5 rounded-badge border border-healthy/25 bg-healthy-soft px-2 py-0.5 font-mono text-[0.6875rem] text-ink">
        <StatusDot tone="healthy" size="sm" />
        <span className="font-semibold">
          {picked?.iface_name ?? `if#${picked?.ifindex ?? "?"}`}
        </span>
        <span className="font-sans text-muted">
          {modeLabel}
          {pct !== null && egress.balance_mode.t !== "failover" ? ` · ${pct}%` : ""}
        </span>
      </span>
    );
  };

  const hasResultStrip = probe.status !== "idle";

  return (
    <div
      data-slot="flow-verdict-probe-bar"
      className="border-b border-hairline bg-surface-subtle/35 px-4 py-2.5 sm:px-5 lg:px-6"
    >
      <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
        {/* Label + Read-Only Indicator */}
        <div className="flex shrink-0 items-center gap-1.5">
          <Radar className="size-3.5 text-accent" strokeWidth={1.85} aria-hidden="true" />
          <label htmlFor="flow-probe-dst-ip" className="text-xs font-medium text-ink">
            {t("networkFlows.probe.label")}
          </label>
          <Tooltip content={t("networkFlows.probe.readOnlyTip")}>
            <span className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface px-1.5 py-0.5 text-[0.6875rem] leading-none text-hint">
              <Eye className="size-2.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("networkFlows.probe.readOnly")}</span>
            </span>
          </Tooltip>
        </div>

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
                      {probe.flowMatch.effective_flow_id_v6 !== probe.flowMatch.effective_flow_id_v4 ? (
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
            <div className="divide-y divide-hairline/70 border-t border-hairline/70 pt-1.5">
              {probe.verdict.verdicts.map((item) => (
                <div
                  key={item.dst_ip}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1.5 py-1.5 first:pt-0.5 last:pb-0"
                >
                  <strong className="font-mono font-semibold text-ink">{item.dst_ip}</strong>
                  <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={2} aria-hidden="true" />
                  {renderRuleSource(item)}
                  <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={2} aria-hidden="true" />
                  {renderMarkBadge(item)}
                  <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={2} aria-hidden="true" />
                  {renderEgress(item)}
                  <span
                    className={cn(
                      "ml-auto inline-flex items-center gap-1 text-[0.6875rem]",
                      !item.cache_consistent ? "text-warn" : item.has_cache ? "text-healthy" : "text-hint",
                    )}
                  >
                    <StatusDot
                      tone={!item.cache_consistent ? "warn" : item.has_cache ? "healthy" : "hint"}
                      size="sm"
                    />
                    <span>
                      {t(
                        !item.cache_consistent
                          ? "networkFlows.probe.cacheDrift"
                          : item.has_cache
                            ? "networkFlows.probe.cacheHit"
                            : "networkFlows.probe.cacheMiss",
                      )}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
