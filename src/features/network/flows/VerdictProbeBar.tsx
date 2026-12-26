import { ArrowUpRight, Ban, Cable, CircleHelp, History, Laptop, Pencil, RotateCw, ScanLine } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { fetchDomainTrace } from "@/lib/api/trace";
import { looksLikeDomain, normalizeDomainInput } from "@/lib/domain/overview";
import { normalizeMac } from "@/lib/domain/flow-identity";
import { ipAddress, portNumber } from "@/lib/domain/policy";
import { FlowPage, type OpenView } from "./FlowStack";
import { PriorityRuler } from "./PriorityRuler";
import { traceFlowEntryMatch, traceFlowVerdict } from "./useFlowsData";
import { parseDstIpList, type FlowDeviceContext, type FlowMatchRequestInput } from "./flows-workbench-model";
import {
  compareTrace,
  retainTraceAddress,
  traceCandidates,
  traceFacts,
  tracePortQuery,
  traceQueryHints,
  verdictCatalogState,
  verdictIpKey,
  verdictPorts,
  type TracePortQuery,
  type TraceReading,
  type VerdictCatalogStale,
} from "./verdict-model";
import type { FlowDirectoryContext } from "./flow-directory-model";

type TraceRun = {
  queryKey: string;
  lastByIp: ReadonlyMap<string, TraceReading>;
  addressChangedFrom?: TraceReading;
  portQuery: TracePortQuery;
  readings: TraceReading[];
  domain?: string;
  policy?: Awaited<ReturnType<typeof fetchDomainTrace>>["policy"];
  policyVersion: string;
};

const validIp = (ip: string) => ipAddress.safeParse(ip).success;

function exitText(reading: TraceReading, t: TFunction) {
  const { egress } = traceFacts(reading);
  if (egress.kind === "lan") return egress.route.iface_name || `if#${egress.route.ifindex}`;
  if (egress.kind === "selected") return egress.target.iface_name || `if#${egress.target.ifindex}`;
  if (egress.kind === "drop") return t(reading.verdict.effective_mark.action.t === "drop" ? "networkFlows.ui.dropped" : "networkFlows.ui.noCandidates");
  return t(egress.kind === "unknown" ? "networkFlows.probe.egressUnknown" : "networkFlows.ui.undetermined");
}

export function VerdictProbeBar({ id, devices, context, policyVersion, syncing = false, staleCatalog, onRetryCatalog, push, highlight, reset }: {
  id?: number; devices: readonly FlowDeviceContext[]; context: FlowDirectoryContext;
  policyVersion: string; syncing?: boolean; staleCatalog?: VerdictCatalogStale; onRetryCatalog?: () => void;
  push: OpenView; highlight: (ids?: ReadonlySet<number>) => void; reset: () => void;
}) {
  const { t } = useTranslation();
  const reference = (n: number) => context.references.get(n) ?? `#${n}`;
  const [selection, setSelection] = useState(`route:${id ?? 0}`);
  const [custom, setCustom] = useState("");
  const [input, setInput] = useState("");
  const [family, setFamily] = useState<"A" | "AAAA">("A");
  const [proto, setProto] = useState("tcp");
  const [port, setPort] = useState("");
  const [result, setResult] = useState<TraceRun>();
  const [srcPort, setSrcPort] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [queued, setQueued] = useState(false);
  const request = useRef<AbortController | null>(null);
  const raw = input.trim();
  const destinations = parseDstIpList(raw);
  const validDestinations = destinations.length > 0 && destinations.every(validIp);
  const domain = !validDestinations && looksLikeDomain(raw) && !/^[\d.]+$/.test(raw) ? normalizeDomainInput(raw) : undefined;
  const ips = validDestinations ? [...new Set(destinations.map(verdictIpKey))] : [];
  const ports = verdictPorts(proto, srcPort, port);
  const { src_port: sourcePort, dst_port: dstPort } = ports;
  const portQuery = tracePortQuery(proto, ports);
  const selectedFiveTuple = selection.startsWith("route:") && context.lanes.some(({ flowId, flow }) =>
    flowId === Number(selection.slice(6)) && flow?.balance_mode?.t === "five_tuple");
  const source: FlowMatchRequestInput = {};
  if (selection === "custom") {
    const value = custom.trim();
    if (/^(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(value)) source.src_mac = normalizeMac(value);
    else if (validIp(value)) {
      if (value.includes(":")) source.src_ipv6 = verdictIpKey(value);
      else source.src_ipv4 = verdictIpKey(value);
    }
  } else if (selection.startsWith("device:")) {
    const device = devices.find((item) => item.id === selection.slice(7));
    if (device?.ipv4 && validIp(device.ipv4)) source.src_ipv4 = verdictIpKey(device.ipv4);
    if (device?.ipv6 && validIp(device.ipv6)) source.src_ipv6 = verdictIpKey(device.ipv6);
    if (device?.mac) source.src_mac = normalizeMac(device.mac);
  }
  const sourceKey = selection === "custom" && !Object.keys(source).length ? custom.trim() : source;
  const destinationKey = domain ? [domain, family] : ips.length ? ips : raw;
  const queryKey = JSON.stringify([selection, sourceKey, destinationKey, proto, dstPort, sourcePort]);
  const current = useRef({ queryKey, policyVersion });
  const runRef = useRef<() => Promise<void>>(null);
  const cancel = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setRunning(false);
    setQueued(false);
  }, []);
  useLayoutEffect(() => {
    current.current.queryKey = queryKey;
    cancel();
  }, [queryKey, cancel]);
  useLayoutEffect(() => {
    if (current.current.policyVersion === policyVersion) return;
    current.current.policyVersion = policyVersion;
    if (request.current) {
      request.current.abort();
      request.current = null;
      setRunning(false);
      setQueued(true);
    }
  }, [policyVersion]);
  useLayoutEffect(() => () => { request.current?.abort(); highlight(); }, [highlight]);

  const busy = running || queued;
  const reading = result?.readings.find(({ verdict }) => verdictIpKey(verdict.dst_ip) === address) ?? result?.readings[0];
  const policyStale = result && policyVersion !== result.policyVersion;
  const inputStale = result && queryKey !== result.queryKey;
  const usable = !!reading && !policyStale && !inputStale && !error && !busy;
  useLayoutEffect(() => {
    if (!usable || !reading) { highlight(); return; }
    const { target } = traceFacts(reading);
    highlight(new Set(target === undefined ? [reading.entry] : [reading.entry, target]));
  }, [reading, usable, highlight]);

  function change<T>(setter: (value: T) => void) {
    return (value: T) => {
      cancel();
      setError("");
      setter(value);
    };
  }

  function validate() {
    if (!domain && !validDestinations) return t("networkFlows.probe.invalidDstIp");
    if (dstPort !== undefined && !portNumber.safeParse(dstPort).success) return t("networkFlows.probe.invalidPort");
    if (sourcePort !== undefined && !portNumber.safeParse(sourcePort).success) return t("networkFlows.probe.invalidSrcPort");
    if (!selection.startsWith("route:") && !Object.keys(source).length) return t("networkFlows.ui.invalidSource");
    return "";
  }

  async function executeRun() {
    request.current?.abort();
    request.current = null;
    const issue = validate();
    if (issue) {
      setRunning(false);
      setQueued(false);
      return setError(issue);
    }
    const requestKey = current.current.queryKey;
    const requestPolicy = current.current.policyVersion;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setRunning(true);
    setError("");
    try {
      const match = selection.startsWith("route:") ? null : await traceFlowEntryMatch(source, signal);
      const entry = (v6: boolean) => match ? v6 ? match.effective_flow_id_v6 : match.effective_flow_id_v4 : Number(selection.slice(6));
      let destinations = ips;
      let policy: TraceRun["policy"];
      if (domain) {
        ({ policy } = await fetchDomainTrace(domain, [], signal, entry(family === "AAAA"), family));
        destinations = [...new Set(policy?.records.filter((r) => r.rr_type === family && validIp(r.data) && r.data.includes(":") === (family === "AAAA")).map((r) => verdictIpKey(r.data)))];
      }
      signal.throwIfAborted();
      const groups = await Promise.all([false, true].map(async (v6) => {
        const dst = destinations.filter((ip) => ip.includes(":") === v6);
        if (!dst.length) return [];
        const response = await traceFlowVerdict({
          flow_id: entry(v6), dst_ips: dst, ...ports,
          l4_proto: proto === "icmp" ? v6 ? 58 : 1 : proto === "tcp" ? 6 : proto === "udp" ? 17 : undefined,
          src_ipv4: v6 ? undefined : source.src_ipv4, src_ipv6: v6 ? source.src_ipv6 : undefined,
        }, signal);
        return response.verdicts.map((verdict) => ({ verdict, entry: entry(v6), source: v6 ? source.src_ipv6 : source.src_ipv4 }));
      }));
      if (signal.aborted || requestKey !== current.current.queryKey || requestPolicy !== current.current.policyVersion) return;
      const readings = groups.flat();
      const previous = result?.queryKey === requestKey ? result.readings : [];
      const { address: nextAddress, lastByIp, addressChangedFrom } =
        retainTraceAddress(readings, previous, reading ? verdictIpKey(reading.verdict.dst_ip) : "");
      setAddress(nextAddress);
      setResult({ queryKey: requestKey, domain, policy, readings, policyVersion: requestPolicy, lastByIp, addressChangedFrom, portQuery });
    } catch {
      if (!signal.aborted) {
        setResult(undefined);
        setError(t("networkFlows.probe.failed"));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setRunning(false);
      }
    }
  }
  runRef.current = executeRun;

  useEffect(() => {
    if (!queued || syncing) return;
    setQueued(false);
    void runRef.current?.();
  }, [queued, syncing]);

  function run() {
    const issue = validate();
    if (issue) {
      cancel();
      return setError(issue);
    }
    if (syncing) {
      request.current?.abort();
      request.current = null;
      setRunning(false);
      setError("");
      setQueued(true);
      return;
    }
    setQueued(false);
    void executeRun();
  }
  const tech = { autoCapitalize: "none", autoCorrect: "off", spellCheck: false };
  const stale = inputStale || policyStale;
  const staleNotice = stale && <div className="flex flex-wrap items-center gap-2">
    <p role="status" className="text-sm text-warn">{t(inputStale ? "networkFlows.probe.inputChanged" : "networkFlows.ui.updated")}</p>
    <Button type="button" size="sm" onClick={() => { cancel(); setResult(undefined); }}>{t("networkFlows.probe.clear")}</Button>
  </div>;
  const catalogNotice = (staleCatalog?.flows || staleCatalog?.dns) && <div data-slot="verdict-catalog-stale" className="flex flex-wrap items-center gap-2">
    <p role="status" className="text-xs text-warn">{t("networkFlows.ui.staleCatalog")}</p>
    {onRetryCatalog && <Button type="button" size="xs" data-action="retry-flows-catalog" onClick={onRetryCatalog}>{t("common.retry")}</Button>}
  </div>;

  function display(item: TraceReading) {
    const { verdict, entry } = item;
    const { egress, target, winner, tie, match, ip, dns, cache } = traceFacts(item);
    const lane = context.lanes.find((lane) => lane.flowId === entry);
    const candidates = traceCandidates(lane, item);
    const local = egress.kind === "lan";
    const Exit = local ? Laptop : egress.kind === "drop" ? Ban : egress.kind === "selected" ? Cable : CircleHelp;
    const winnerLabel = t(winner === "dns" ? "networkFlows.detail.dns" : tie ? "networkFlows.ui.port" : "networkFlows.detail.destination");
    const why = tie ? t("networkFlows.ui.tie", { winner: winnerLabel }) : ip && dns ? t("networkFlows.ui.competition", { winner: winnerLabel })
      : t(result?.domain ? "networkFlows.ui.resolved" : "networkFlows.ui.single", { winner: winnerLabel });
    const action = verdict.effective_mark.action.t;
    const describe = (value: TraceReading) => {
      const facts = traceFacts(value);
      return [facts.target !== undefined && reference(facts.target), exitText(value, t), facts.match &&
        `${t(facts.winner === "dns" ? "networkFlows.detail.dns" : "networkFlows.detail.destination")} ${facts.match.priority}`].filter(Boolean).join("  ·  ");
    };
    function openCandidates() {
      const [item] = candidates;
      if (candidates.length === 1 && item) {
        if (item.kind === "dns") push({ view: "dns", id: entry, rule: item.rule });
        else push({ view: "destination", id: entry, rule: item.rule });
      } else push({ view: "rules", scope: { id: entry, tab: winner ?? "priority", candidates: candidates.map(({ key }) => key) } });
    }
    const previous = (item === result?.readings[0] ? result?.addressChangedFrom : undefined)
      ?? result?.lastByIp.get(verdictIpKey(verdict.dst_ip));
    const compare = previous && compareTrace(previous, item);
    const { egressSimulated, cacheLabel } = traceQueryHints(item, lane, result?.portQuery ?? "scan", staleCatalog?.flows);
    const { ruleStale, exitStale } = verdictCatalogState(item, staleCatalog, syncing);
    return <div data-slot="flow-verdict-banner" data-family={verdict.dst_ip.includes(":") ? "ipv6" : "ipv4"} className="space-y-4">
      {staleNotice}
      {catalogNotice}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-xs text-muted">
            <span className="rounded-badge bg-accent-soft px-1.5 py-0.5 font-mono font-medium text-accent">{reference(entry)}</span>
            <ArrowUpRight aria-hidden="true" className="size-3.5" />{t("networkFlows.ui.result")}
          </p>
          <h3 className="my-1 flex items-center gap-2 font-mono text-[28px] leading-9 font-semibold tracking-tight">
            <Exit className="size-5 shrink-0 text-muted" strokeWidth={1.7} aria-hidden="true" />{exitText(item, t)}
          </h3>
          <p className="text-sm text-muted">{local ? t(`networkFlows.ui.${egress.route.kind}`)
            : egress.kind === "drop" ? null
            : action === "redirect" ? t("networkFlows.ui.redirected", { route: reference(target ?? verdict.effective_mark.flow_id) })
            : action === "direct" ? t("networkFlows.lanes.markDirect") : action === "drop" ? null
            : t("networkFlows.ui.keep", { route: reference(entry) })}</p>
          {egress.kind === "undetermined" && <p data-slot="verdict-undetermined-target" className="text-xs text-muted">
            {egress.candidates.map((c) => c.iface_name ?? `if#${c.ifindex}`).join(" · ")}</p>}
        </div>
        <SelectMenu label={t("networkFlows.ui.address")} value={verdict.dst_ip} disabled={busy || stale} onChange={(ip) => setAddress(verdictIpKey(ip))}
          options={result?.readings.map(({ verdict: v }) => ({ value: v.dst_ip, label: `${v.dst_ip.includes(":") ? "IPv6" : "IPv4"} · ${v.dst_ip}` })) ?? []} />
      </div>
      {egressSimulated && !stale && <p className="text-xs text-muted">{t("networkFlows.probe.sourcePortDefault")}</p>}
      {!local && <div className="rounded-card border border-hairline bg-surface/70 px-4 py-3 md:px-6">
        <PriorityRuler reading={item} previous={compare !== "addressChanged" ? previous : undefined} />
        {match && <p className="mt-2 border-t border-hairline pt-3 text-[13px]">{why}</p>}
      </div>}
      {previous && compare && <div data-slot="trace-comparison" className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 rounded-card bg-surface-subtle px-4 py-3 text-[13px] motion-safe:transition-colors motion-safe:duration-200">
        <strong className="col-span-2 mb-1 flex items-center gap-2"><History className="size-3.5 text-muted" aria-hidden="true" />{t(`networkFlows.ui.${compare}`, { name: exitText(item,t) })}</strong>
        {compare !== "addressChanged" ? <>
          <span className="text-muted">{t("networkFlows.ui.previous")}</span><span className="font-mono text-muted">{describe(previous)}</span>
          <span>{t("networkFlows.ui.current")}</span><span className="font-mono">{describe(item)}</span>
        </> : <span className="col-span-2 font-mono">{`${previous.verdict.dst_ip} → ${verdict.dst_ip}`}</span>}
      </div>}
      <div className="flex flex-wrap items-center gap-3">
        {!!candidates.length && usable && !ruleStale && <Button size="sm" data-action="inspect-verdict" onClick={openCandidates}>
          <Pencil className="size-3.5" aria-hidden="true" />{t(candidates.length === 1 ? "networkFlows.ui.corresponding" : "networkFlows.ui.candidates", { count: candidates.length })}</Button>}
        {usable && !exitStale && target !== undefined && <Button size="sm" onClick={() => push({ view: "exit", id: target })}><Cable className="size-3.5" aria-hidden="true" />{t("networkFlows.ui.viewExit")}</Button>}
        {usable && !ruleStale && !local && !match && <Button size="sm" onClick={() => push({ view: "rules", scope: { id: entry, tab: "priority" } })}>{t("networkFlows.lanes.addDstRule")}</Button>}
        <span className={cache === "cacheDrift" ? "text-xs text-warn" : "text-xs text-muted"}>{t(`networkFlows.probe.${cacheLabel}`)}</span>
        {usable && cache === "cacheDrift" && <Button size="sm" onClick={reset}>{t("networkFlows.actions.resetCache")}</Button>}
      </div>
      <details className="space-y-2 text-xs text-muted">
        <summary className="cursor-pointer text-[13px] font-medium text-ink">{t("networkFlows.ui.details")}</summary>
        <p>{t("networkFlows.probe.entryResolved")} · { `#${entry} ${context.names.get(entry) ?? ""}` }</p>
        {result?.domain && <p>{result.domain} · {result.policy?.records.map((record) => record.data).join(", ")} · {result.policy?.upstream}</p>}
        {result?.domain && <p>{t("networkFlows.ui.configRule")} · {result.policy?.rule ?? result.policy?.ruleId ?? result.policy?.redirect ?? t("networkFlows.ui.miss")}</p>}
        {!local && <p>{t("networkFlows.ui.runtime")} · {dns?.priority ?? t("networkFlows.ui.noMark")}</p>}
        {verdict.cache && cache !== "cacheUnchecked" && <p data-slot="verdict-cache-layers">{(["l1", "l2", "wan_pin"] as const).map((layer, i) =>
          `${["L1","L2","WanPin"][i]} ${verdict.cache!.entries.filter((entry) => entry.layer === layer).length}${verdict.cache!.total_entries > verdict.cache!.entries.length ? "+" : ""}`).join(" · ")}</p>}
      </details>
    </div>;
  }
  return <FlowPage title={t("networkFlows.workbench.verdictProbe")}>
    <section data-slot="flow-verdict-probe-bar" className="space-y-5">
      <form className="space-y-3 border-b border-hairline pb-4" onSubmit={(event) => { event.preventDefault(); void run(); }}>
        <div className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
          <SelectMenu variant="field" searchable label={t("networkFlows.probe.flowLabel")} value={selection} onChange={change(setSelection)}
            options={[...Array.from(context.references, ([id, label]) => ({ value: `route:${id}`, label, searchText: `#${id}` })),
              { value: "custom", label: t("networkFlows.probe.deviceCustom") },
              ...devices.map((d) => ({ value: `device:${d.id}`, label: d.name, meta: d.ipv4 ?? d.mac ?? undefined }))]} />
          <Input {...tech} aria-label={t("networkFlows.probe.dstIpLabel")} value={input} onChange={(e) => change(setInput)(e.target.value)} placeholder={t("networkFlows.probe.dstIpLabel")} />
          <Button type="submit" size="lg" variant="primary" aria-busy={busy} data-action="run-flow-verdict">
            {result ? <RotateCw className="size-3.5" aria-hidden="true" /> : <ScanLine className="size-3.5" aria-hidden="true" />}
            {t(busy ? "networkFlows.probe.running" : result ? "networkFlows.ui.retest" : "networkFlows.ui.test")}
          </Button>
        </div>
        {selection === "custom" && <Input {...tech} aria-label={t("networkFlows.probe.sourceInputPlaceholder")} value={custom} onChange={(e) => change(setCustom)(e.target.value)} placeholder={t("networkFlows.probe.sourceInputPlaceholder")} />}
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu label={t("networkFlows.ui.family")} value={family} onChange={change<"A" | "AAAA">(setFamily)}
            options={[{ value: "A", label: "IPv4 · A" }, { value: "AAAA", label: "IPv6 · AAAA" }]} />
          <SelectMenu label={t("networkFlows.probe.protocolLabel")} value={proto} onChange={change(setProto)}
            options={["tcp","udp","icmp","any"].map((value) => ({ value, label: value === "any" ? t("networkFlows.probe.protoAny") : value.toUpperCase() }))} />
          <div className="w-24"><Input disabled={proto === "any"} type="number" min={1} max={65535} aria-label={t("networkFlows.probe.dstPortPlaceholder")} placeholder={t("networkFlows.probe.dstPortPlaceholder")} value={port} onChange={(e) => change(setPort)(e.target.value)} /></div>
          <div className="w-32"><Input {...tech} disabled={proto === "any"} type="number" min={1} max={65535} aria-label={t("networkFlows.probe.srcPortPlaceholder")} placeholder={t("networkFlows.probe.srcPortPlaceholder")} value={srcPort} onChange={(e) => change(setSrcPort)(e.target.value)} /></div>
        </div>
        {selectedFiveTuple && portQuery === "simulated" && (!reading || stale) &&
          <p className="text-xs text-muted">{t("networkFlows.probe.sourcePortDefault")}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <GuideHoverCard
            topic="flowVerdictTest"
            facts={usable && reading ? [
              { label: t("networkFlows.ui.result"), value: exitText(reading, t) },
              { label: t("networkFlows.ui.address"), value: reading.verdict.dst_ip },
            ] : []}
          >
            {t("networkFlows.probe.readOnly")}
          </GuideHoverCard>
          <GuideHoverCard topic="routeCache" facts={[]}>
            {t("guide.routeCache.title")}
          </GuideHoverCard>
        </div>
      </form>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!error && (reading ? display(reading) : <div className="space-y-2 text-sm text-muted">
        {staleNotice}
        {catalogNotice}
        <p>{t(result ? "networkFlows.ui.noAddress" : "networkFlows.probe.readOnlyTip")}</p>
        {result?.domain && <p>{result.domain} · {t("networkFlows.ui.configRule")} · {result.policy?.rule ?? result.policy?.ruleId ?? result.policy?.redirect ?? t("networkFlows.ui.miss")}</p>}
      </div>)}
    </section>
  </FlowPage>;
}
