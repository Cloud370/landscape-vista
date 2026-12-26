import { useId, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FormField, FormError, Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { SwitchRow } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { parseRulePriority, RULE_PRIORITY_MAX } from "@/lib/domain/policy";
import type { saveDnsRule } from "@/lib/api/dns";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { DnsSourceBuilder } from "../dns/DnsSourceBuilder";
import { PolicyCatalogField } from "../dns/PolicyCatalogField";
import {
  buildFlowLanes, buildUpstreamIndex, EMPTY_DNS_SOURCE_TEXT, extractApiErrorId, findEarlierDnsRule,
  hasDnsRuleIndexConflict, parseDnsInteger, suggestNextRuleIndex, validateDnsRuleDraft,
  type DnsFlowLane, type DnsUpstreamIndexItem,
} from "../dns/dns-workbench-model";
import { dnsWorkbenchQuery } from "../dns/useDnsRules";
import { routeOptions, type FlowDnsRule } from "./flow-directory-model";
import { FlowPage } from "./FlowStack";

interface Props {
  id: number; names: ReadonlyMap<number, string>; rule?: FlowDnsRule; target?: number;
  isSaving: (id?: string) => boolean;
  saveRule: (...args: Parameters<typeof saveDnsRule>) => Promise<Awaited<ReturnType<typeof saveDnsRule>> | undefined>;
  onClose: () => void; onSaved: () => void; onExit: (id: number) => void;
}

export function FlowDnsEditor(props: Props) {
  const { t } = useTranslation();
  const query = useQuery(dnsWorkbenchQuery);
  if (!query.data) return <FlowPage title={t("networkFlows.workbench.dns")}>
    <p role="status">{t(query.isError ? "networkFlows.inspector.dnsEditUnavailable" : "common.loading")}</p>
    {query.isError && <Button onClick={() => void query.refetch()}>{t("common.retry")}</Button>}
  </FlowPage>;
  return <RuleForm {...props} lanes={buildFlowLanes(query.data, props.names)} upstreams={buildUpstreamIndex(query.data)}
    onRefresh={() => void query.refetch()} />;
}

function RuleForm({ id, rule, target, names, lanes, upstreams, onSaved, onClose, onExit, onRefresh, isSaving, saveRule }: Props & {
  lanes: readonly DnsFlowLane[]; upstreams: readonly DnsUpstreamIndexItem[]; onRefresh: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const form = useId();
  const session = useEditorSession(form);
  const [snapshot, setSnapshot] = useState(rule);
  const saving = isSaving(snapshot?.id);
  const [error, setError] = useState("");
  const [serverIndexError, setServerIndexError] = useState<string>();
  const [text, setText] = useState(EMPTY_DNS_SOURCE_TEXT);
  const [pending, setPending] = useState<"domain" | "geo" | null>(null);
  const rules = (n: number) => lanes.find((lane) => lane.flowId === n)?.rules ?? [];
  const options = routeOptions(names);
  const [sourceId, setSourceId] = useState(String(id));
  const [index, setIndex] = useState(String(rule?.index ?? suggestNextRuleIndex(rules(id))));
  const [name, setName] = useState(rule?.name ?? "");
  const [source, setSource] = useState<FlowDnsRule["source"]>(rule?.source ?? []);
  const [upstream, setUpstream] = useState(rule?.upstream_id ?? upstreams[0]?.id ?? "");
  const [filter, setFilter] = useState<FlowDnsRule["filter"]>(rule?.filter ?? "unfilter");
  const [enabled, setEnabled] = useState(rule?.enable ?? true);
  const [reuse, setReuse] = useState(rule?.mark.allow_reuse_port ?? false);
  const [action, setAction] = useState<FlowDnsRule["mark"]["action"]["t"]>(rule?.mark.action.t ?? (target !== undefined ? "redirect" : "keep_going"));
  const [redirect, setRedirect] = useState(String(rule?.mark.flow_id ?? target ?? 0));
  const parsedSourceId = parseDnsInteger(sourceId, 255);
  const priority = parseRulePriority(index);
  const currentRules = parsedSourceId === null ? [] : rules(parsedSourceId);
  const indexConflict = parsedSourceId !== null && priority !== null
    && hasDnsRuleIndexConflict(parsedSourceId, priority, currentRules, snapshot);
  const indexError = priority === null
    ? t("networkDns.errors.invalidIndex")
    : indexConflict
      ? t("networkDns.errors.indexConflict", { index: priority })
      : serverIndexError;
  const earlier = enabled && priority !== null && !indexConflict && findEarlierDnsRule(currentRules, priority, source, snapshot?.id);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || indexConflict) return;
    setError("");
    setServerIndexError(undefined);
    const parsed = validateDnsRuleDraft(index, sourceId, text);
    const to = action === "redirect" ? parseDnsInteger(redirect, 255) : 0;
    setPending(parsed.pendingSource);
    if (parsed.index === null || parsed.flowId === null || to === null || !upstream || parsed.pendingSource) {
      setError(parsed.index === null ? "" : t(!upstream ? "networkDns.errors.invalidUpstream"
        : parsed.pendingSource ? "networkDns.errors.validationFailed" : "networkDns.errors.invalidFlowId"));
      return;
    }
    if (hasDnsRuleIndexConflict(parsed.flowId, parsed.index, rules(parsed.flowId), snapshot)) return;
    const current = session.current;
    const data = { name: name.trim(), index: parsed.index, enable: enabled, upstream_id: upstream, filter, source,
      mark: { action: { t: action }, flow_id: to, allow_reuse_port: reuse } };
    const result = snapshot ? await saveRule(snapshot, data) : await saveRule(null, { ...data, flow_id: parsed.flowId, qos: null });
    if (!result) return;
    if (result.kind === "success") {
      if (session.current === current) setSnapshot(result.data);
      notify(t(snapshot ? "networkDns.ruleModal.savedToast" : "networkDns.ruleModal.createdToast", { name: name || `#${index}` }), "success");
      onSaved();
    } else if (session.current === current) {
      if (result.kind === "conflict" && extractApiErrorId(result.error) === "dns_rule.index_conflict") {
        setServerIndexError(t("networkDns.errors.indexConflict", { index: parsed.index }));
        onRefresh();
      } else {
        setError(t(result.kind === "stale" ? "networkFlows.errors.stale"
          : result.kind === "conflict" ? "networkFlows.errors.conflict" : "networkFlows.errors.saveFailed"));
      }
    }
  }
  return <FlowPage title={t(snapshot ? "networkDns.ruleModal.editTitle" : "networkDns.ruleModal.createTitle")} footer={<>
    <Button type="button" className="mr-auto" onClick={onClose}>{t("forms.cancel")}</Button>
    <Button type="submit" form={form} variant="primary" disabled={saving || !upstreams.length} data-action="submit-dns-rule">
      {t(snapshot ? "networkDns.ruleModal.save" : "networkDns.ruleModal.create")}
    </Button>
  </>}>
    <form id={form} onSubmit={save} noValidate className="space-y-4">
      {error && <FormError>{error}</FormError>}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField htmlFor={form+"-name"} label={t("networkDns.ruleModal.name")}>
          <Input id={form+"-name"} value={name} disabled={saving} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField htmlFor={form+"-index"} label={t("networkDns.ruleModal.index")} error={indexError}>
          <Input id={form+"-index"} type="number" min={0} max={RULE_PRIORITY_MAX} value={index} disabled={saving} aria-invalid={!!indexError}
            aria-describedby={indexError ? form+"-index-error" : undefined} onChange={(e) => {
              setIndex(e.target.value);
              setServerIndexError(undefined);
            }} />
          {earlier && <p className="text-xs text-warn">{t("networkDns.ruleModal.shadowWarning", { index: earlier.index })}</p>}
        </FormField>
        <FormField htmlFor={form+"-source"} label={t("networkFlows.dstModal.flowId")}>
          <SelectMenu variant="field" searchable id={form+"-source"} label={t("networkFlows.dstModal.flowId")} value={sourceId} options={options} disabled={saving || !!snapshot}
            onChange={(value) => {
              if (Number(index) === suggestNextRuleIndex(rules(Number(sourceId)))) setIndex(String(suggestNextRuleIndex(rules(Number(value)))));
              setSourceId(value);
              setServerIndexError(undefined);
            }} />
        </FormField>
        <FormField htmlFor={form+"-upstream"} label={t("networkDns.ruleModal.upstream")}>
          {upstreams.length ? <SelectMenu variant="field" searchable={upstreams.length > 8} id={form+"-upstream"} label={t("networkDns.ruleModal.upstream")}
            value={upstream} disabled={saving} onChange={setUpstream} options={upstreams.map((item) => ({ value: item.id, label: item.displayName, description: item.endpointSummary }))} /> :
            <FormError>{t("networkDns.ruleModal.upstreamEmpty")}</FormError>}
        </FormField>
        <FormField htmlFor={form+"-action"} label={t("networkDns.ruleModal.markAction")}>
          <SelectMenu variant="field" id={form+"-action"} label={t("networkDns.ruleModal.markAction")} value={action} disabled={saving} onChange={setAction}
            options={[{ value: "keep_going", label: t("networkFlows.lanes.markKeepGoing") }, { value: "direct", label: t("networkFlows.lanes.markDirect") },
              { value: "redirect", label: t("networkFlows.lanes.redirectAction") }, { value: "drop", label: t("networkFlows.lanes.markDrop") }]} />
        </FormField>
        {action === "redirect" && <FormField htmlFor={form+"-target"} label={t("networkFlows.dstModal.targetFlowId")}>
          <PolicyCatalogField id={form+"-target"} label={t("networkFlows.dstModal.targetFlowId")} options={options} value={redirect} disabled={saving} onChange={setRedirect} />
          <Button type="button" size="sm" disabled={parseDnsInteger(redirect,255) === null} onClick={() => onExit(Number(redirect))}>{t("networkFlows.ui.viewExit")}</Button>
        </FormField>}
        <FormField htmlFor={form+"-filter"} label={t("networkDns.ruleModal.filter")}>
          <SelectMenu variant="field" id={form+"-filter"} label={t("networkDns.ruleModal.filter")} value={filter} disabled={saving} onChange={setFilter}
            options={[{ value: "unfilter", label: t("networkDns.pipeline.filterUnfilter") }, { value: "only_ipv4", label: t("networkDns.pipeline.filterIpv4") },
              { value: "only_ipv6", label: t("networkDns.pipeline.filterIpv6") }]} />
        </FormField>
      </div>
      <SwitchRow label={t("networkDns.ruleModal.enable")} checked={enabled} disabled={saving} onChange={setEnabled} />
      <SwitchRow label={t("networkDns.ruleModal.markReusePort")} checked={reuse} disabled={saving} onChange={setReuse} />
      <DnsSourceBuilder disabled={saving} text={text} onTextChange={(next) => { setText(next); setPending(null); }} pendingError={pending}
        sources={source} onChange={setSource} emptyHintKey="networkDns.sourceBuilder.emptyRuleHint" />
    </form>
  </FlowPage>;
}
