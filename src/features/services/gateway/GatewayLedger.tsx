import { Fragment, useId, useState, type MouseEvent } from "react";
import { ChevronDown, Copy, LockKeyhole, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isGatewayRuleEditable, targetAddress, toggleGatewayExpansion, type GatewayCertificate, type GatewayRule } from "./gateway-model";

const desktopGrid = "@min-[44rem]/proxy:grid-cols-[3.35rem_minmax(0,1.5fr)_6.25rem_4.25rem_minmax(0,1fr)_minmax(0,1.25fr)_1.75rem] @min-[62rem]/proxy:grid-cols-[3.35rem_minmax(0,1.5fr)_7.75rem_5.25rem_minmax(0,1.1fr)_minmax(0,1.3fr)_6.75rem_1.75rem]";
const rowGrid = "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)_auto] items-center gap-x-2 px-3 @min-[44rem]/proxy:px-4";

type Policy = Pick<GatewayRule, "loadBalance" | "healthCheck" | "targets">;
type CertificateIndex = ReadonlyMap<string, GatewayCertificate | null>;

function PolicyCell({ loadBalance, healthCheck, inline = false }: Policy & { inline?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cn("min-w-0 text-xs leading-tight text-muted", inline ? "flex items-center gap-1" : "grid justify-items-start gap-0.5")}>
      <span className="max-w-full truncate">{t(`servicesGateway.balance.${loadBalance ?? "round_robin"}`, { defaultValue: t("servicesGateway.balance.unknown") })}</span>
      {healthCheck && (
        <Tooltip content={t("servicesGateway.healthConfigured")}>
          <span>
            <span role="img" aria-label={t("servicesGateway.healthConfigured")} className="rounded-badge bg-surface-subtle px-1 font-medium">
              {t("servicesGateway.healthShort")}
            </span>
          </span>
        </Tooltip>
      )}
    </div>
  );
}

function UpstreamCell({ targets }: Pick<Policy, "targets">) {
  const { t } = useTranslation();
  const target = targets[0];
  if (!target) return <span className="text-xs text-muted">{t("servicesGateway.noTargets")}</span>;

  const tls = targets.some((item) => item.tls);
  const skipVerify = targets.some((item) => item.tls && item.skipCertVerify);
  const weighted = targets.some((item) => item.weight !== target.weight);
  return (
    <div className="grid min-w-0 justify-items-start gap-1 text-xs leading-tight">
      <div className="flex w-full min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate font-mono">{targetAddress(target)}</span>
        {targets.length > 1 && <span className="shrink-0 text-muted">{t("servicesGateway.more", { count: targets.length - 1 })}</span>}
      </div>
      {(tls || weighted) && (
        <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-muted">
          {tls && <LockKeyhole aria-label={t("servicesGateway.upstreamUsesTls")} role="img" className="size-3 shrink-0" />}
          {skipVerify && <Badge variant="warn">{t("servicesGateway.skipShort")}</Badge>}
          {weighted && <span className="truncate">{t("servicesGateway.weighted")}</span>}
        </div>
      )}
    </div>
  );
}

function CertificateCell({ cert }: { cert: GatewayCertificate | null }) {
  const { t } = useTranslation();
  if (!cert) return <span className="text-xs font-medium text-warn">{t("servicesGateway.cert.missing")}</span>;
  const valid = cert.status === "valid";
  const label = valid && cert.daysLeft !== null
    ? t("servicesGateway.cert.days", { count: cert.daysLeft })
    : t(`servicesGateway.cert.${cert.status}`, { defaultValue: t("servicesGateway.cert.unknown") });
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 text-xs", valid ? "text-muted" : "text-warn")}>
      {valid
        ? <LockKeyhole className="size-3 shrink-0" aria-hidden="true" />
        : <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />}
      <span className="truncate tabular-nums">{label}</span>
    </span>
  );
}

function RuleCertificate({ rule, certificates }: { rule: GatewayRule; certificates: CertificateIndex }) {
  const { t } = useTranslation();
  if (rule.type !== "host") return <span aria-label={t("servicesGateway.cert.notApplicable")}>{"\u2014"}</span>;
  const matches = rule.domains.map((domain) => certificates.get(domain) ?? null);
  const missing = matches.filter((cert) => !cert).length;
  if (!matches.length || missing === matches.length) return <CertificateCell cert={null} />;
  const limitingCert = matches.reduce<GatewayCertificate | null>((selected, cert) => {
    if (!cert) return selected;
    if (!selected) return cert;
    if (cert.status !== selected.status) {
      if (cert.status === "valid") return selected;
      if (selected.status === "valid") return cert;
    }
    return (cert.daysLeft ?? -Infinity) < (selected.daysLeft ?? -Infinity) ? cert : selected;
  }, null);
  return (
    <div className="grid justify-items-start gap-0.5 leading-tight">
      <CertificateCell cert={limitingCert} />
      {missing > 0 && <span className="max-w-full truncate text-xs text-warn">{t("servicesGateway.cert.partial", { count: missing })}</span>}
    </div>
  );
}

function TreeRows({ groups, id }: { groups: GatewayRule["pathGroups"]; id: string }) {
  const { t } = useTranslation();
  return (
    <ul id={id} aria-label={t("servicesGateway.editor.pathGroups")} className="bg-surface-subtle/45">
      {groups.map((group, index) => (
        <li key={group.prefix} data-slot="proxy-path-row"
          className={cn(rowGrid, desktopGrid, "relative h-10 border-t border-hairline pl-7 @min-[44rem]/proxy:pl-4")}>
          <span aria-hidden="true"
            className={cn("pointer-events-none absolute top-0 left-4 w-2.5 border-l border-b border-hairline @min-[44rem]/proxy:left-9",
              index === groups.length - 1 ? "h-1/2" : "h-full border-b-0 after:absolute after:top-1/2 after:left-0 after:w-2.5 after:border-t after:border-hairline")} />
          <div className="min-w-0 @min-[44rem]/proxy:col-span-3 @min-[44rem]/proxy:col-start-2 @min-[44rem]/proxy:row-start-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 truncate font-mono text-xs font-medium">{group.prefix}</span>
              <Badge>{t(`servicesGateway.rewrite.${group.rewriteMode}`)}</Badge>
            </span>
            <div className="@min-[44rem]/proxy:hidden"><PolicyCell {...group} inline /></div>
          </div>
          <div className="col-span-2 min-w-0 @min-[44rem]/proxy:col-span-1 @min-[44rem]/proxy:col-start-6 @min-[44rem]/proxy:row-start-1">
            <UpstreamCell targets={group.targets} />
          </div>
          <div className="hidden min-w-0 @min-[44rem]/proxy:col-start-5 @min-[44rem]/proxy:row-start-1 @min-[44rem]/proxy:block @min-[62rem]/proxy:col-start-7">
            <PolicyCell {...group} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function GatewayLedgerRow({ rule, certificates, expanded, busy, onExpand, onInspect, onToggle, onEdit, onDuplicate, onDelete }: {
  rule: GatewayRule;
  certificates: CertificateIndex;
  expanded: boolean;
  busy: boolean;
  onExpand: () => void;
  onInspect: (rule: GatewayRule) => void;
  onToggle: (rule: GatewayRule, enabled: boolean) => void;
  onEdit: (rule: GatewayRule) => void;
  onDuplicate: (rule: GatewayRule) => void;
  onDelete: (rule: GatewayRule) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const editable = isGatewayRuleEditable(rule);
  const firstHost = rule.domains[0] ?? t("servicesGateway.anyHost");
  const name = rule.name || firstHost;
  const open = expanded && rule.pathGroups.length > 0;

  function inspectRow(event: MouseEvent) {
    if (event.target instanceof Element && !event.target.closest("button, a, [popover]")) onInspect(rule);
  }

  return (
    <li>
      <div data-slot="proxy-rule-row"
        className={cn(rowGrid, desktopGrid, "cursor-pointer gap-y-1 py-2.5 hover:bg-surface-subtle/40 @min-[44rem]/proxy:h-[52px] @min-[44rem]/proxy:py-0")}
        onClick={inspectRow}>
        <div className="col-start-3 row-start-1 flex items-center gap-0.5 @min-[44rem]/proxy:col-start-1">
          <Switch size="sm" checked={rule.enabled} disabled={!editable || busy || !rule.id}
            aria-label={t("servicesGateway.toggleLabel", { name })}
            aria-describedby={editable ? undefined : `${id}-legacy`}
            onCheckedChange={(enabled) => onToggle(rule, enabled)} />
          {!editable && (
            <>
              <span id={`${id}-legacy`} className="sr-only">{t("guide.gatewayLegacyPrefix.description")}</span>
              <GuideHoverCard topic="gatewayLegacyPrefix" facts={[]} />
            </>
          )}
        </div>
        <div className="col-span-2 col-start-1 row-start-1 min-w-0 @min-[44rem]/proxy:col-span-1 @min-[44rem]/proxy:col-start-2">
          <button type="button" onClick={() => onInspect(rule)} aria-haspopup="dialog"
            className="block w-full min-w-0 cursor-pointer rounded-sm text-left outline-accent focus-visible:outline-2">
            <span className="flex min-w-0 items-center gap-1.5 leading-tight">
              <span className="truncate font-mono text-[13px] font-medium">{firstHost}</span>
              {rule.domains.length > 1 && <span className="shrink-0 text-xs text-muted">{t("servicesGateway.more", { count: rule.domains.length - 1 })}</span>}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs leading-tight text-muted">
              <span className="truncate">{rule.name || t("servicesGateway.unnamed")}</span>
              {!rule.enabled && <span className="shrink-0">{t("servicesGateway.paused")}</span>}
            </span>
          </button>
        </div>
        <div className="col-start-1 row-start-2 min-w-0 @min-[44rem]/proxy:col-start-3 @min-[44rem]/proxy:row-start-1">
          <Badge>{t(`servicesGateway.mode.${rule.type}`)}</Badge>
        </div>
        <div className="col-start-2 row-start-2 min-w-0 text-xs text-muted @min-[44rem]/proxy:col-start-4 @min-[44rem]/proxy:row-start-1">
          <RuleCertificate rule={rule} certificates={certificates} />
        </div>
        <div className="col-start-1 row-start-3 flex min-w-0 items-center gap-0.5 @min-[44rem]/proxy:col-start-5 @min-[44rem]/proxy:row-start-1">
          {rule.paths.length > 0 ? (
            <>
              <div className="grid min-w-0 text-xs leading-tight">
                <span className="truncate font-mono">{rule.paths[0]}</span>
                {rule.paths.length > 1 && <span className="truncate font-mono text-muted">{rule.paths.slice(1, 3).join(" · ")}</span>}
              </div>
              <Button type="button" size="xs" variant={open ? "subtle" : "ghost"}
                aria-label={t(open ? "servicesGateway.hidePaths" : "servicesGateway.showPaths", { name, count: rule.pathGroups.length })}
                aria-expanded={open} aria-controls={open ? `${id}-paths` : undefined}
                onClick={onExpand}>
                <ChevronDown className={cn("size-3", open && "rotate-180")} aria-hidden="true" />
                {rule.pathGroups.length}
              </Button>
            </>
          ) : <span className="truncate font-mono text-xs text-muted">{rule.legacyPrefix ?? "\u2014"}</span>}
        </div>
        <div className="col-span-2 col-start-2 row-start-3 min-w-0 @min-[44rem]/proxy:col-span-1 @min-[44rem]/proxy:col-start-6 @min-[44rem]/proxy:row-start-1">
          <UpstreamCell targets={rule.targets} />
        </div>
        <div className="hidden min-w-0 @min-[62rem]/proxy:col-start-7 @min-[62rem]/proxy:row-start-1 @min-[62rem]/proxy:block">
          <PolicyCell {...rule} />
        </div>
        <div className="col-start-3 row-start-2 justify-self-end @min-[44rem]/proxy:col-start-7 @min-[44rem]/proxy:row-start-1 @min-[62rem]/proxy:col-start-8">
          <RowActionMenu label={t("servicesGateway.actions", { name })} disabled={busy || !rule.id} items={[
            ...(editable ? [
              { id: "edit", label: t("servicesGateway.edit"), icon: Pencil, onSelect: () => onEdit(rule) },
              { id: "duplicate", label: t("servicesGateway.duplicate"), icon: Copy, onSelect: () => onDuplicate(rule) },
            ] : []),
            { id: "delete", label: t("servicesGateway.delete"), icon: Trash2, tone: "danger", onSelect: () => onDelete(rule) },
          ]} />
        </div>
      </div>
      {open && <TreeRows groups={rule.pathGroups} id={`${id}-paths`} />}
    </li>
  );
}

type RowProps = Omit<Parameters<typeof GatewayLedgerRow>[0], "rule" | "expanded" | "onExpand" | "busy">;

export function GatewayLedger({ rules, busy, ...rowProps }: RowProps & {
  rules: GatewayRule[];
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  return (
    <section className="@container/proxy" aria-label={t("servicesGateway.ledger")}>
      <div className={cn(rowGrid, desktopGrid, "hidden h-8 border-b border-hairline bg-surface-subtle/45 text-xs font-medium text-muted @min-[44rem]/proxy:grid")}>
        <span>{t("servicesGateway.columns.enabled")}</span>
        <span>{t("servicesGateway.columns.host")}</span>
        <span>{t("servicesGateway.columns.mode")}</span>
        <span className="inline-flex items-center gap-0.5">
          {t("servicesGateway.columns.cert")}
          <GuideHoverCard topic="gatewayReverseProxy" facts={[]} />
        </span>
        <span>{t("servicesGateway.columns.paths")}</span>
        <span>{t("servicesGateway.columns.upstream")}</span>
        <span className="hidden @min-[62rem]/proxy:block">{t("servicesGateway.columns.policy")}</span>
      </div>
      <ul data-slot="proxy-ledger" className="divide-y divide-hairline">
        {rules.map((rule, index) => {
          const key = rule.id ?? `unidentified-${index}`;
          return (
            <GatewayLedgerRow key={key} rule={rule} {...rowProps} busy={busy}
              expanded={expanded.has(key)} onExpand={() => setExpanded((current) => toggleGatewayExpansion(current, key))} />
          );
        })}
      </ul>
    </section>
  );
}

function UpstreamDetails({ policy }: { policy: Policy }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <PolicyCell {...policy} />
      {policy.targets.length ? (
        <ul className="divide-y divide-hairline border-t border-hairline">
          {policy.targets.map((target, index) => (
            <li key={index} className="grid min-w-0 gap-0.5 py-1.5 text-xs">
              <span className="font-mono font-medium [overflow-wrap:anywhere]">{targetAddress(target)}</span>
              <span className="text-muted">{[
                t("servicesGateway.targetWeight", { weight: target.weight }),
                t(target.tls ? "servicesGateway.upstreamUsesTls" : "servicesGateway.upstreamPlain"),
                target.tls && target.skipCertVerify ? t("servicesGateway.skipShort") : null,
              ].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-muted">{t("servicesGateway.noTargets")}</p>}
    </div>
  );
}

export function GatewayInspector({ rule, certificates, onClose }: {
  rule: GatewayRule | null;
  certificates: CertificateIndex;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ResponsiveDrawer open={rule !== null} onOpenChange={(open) => { if (!open) onClose(); }}
      title={rule?.name || rule?.domains[0] || t("servicesGateway.ledger")}
      subtitle={rule ? t(`servicesGateway.mode.${rule.type}`) : undefined}
      closeLabel={t("servicesGateway.close")} width="compact">
      {rule && (
        <div data-slot="proxy-inspector" className="space-y-4 text-ink">
          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">{t("servicesGateway.columns.host")}</h3>
              <Badge>{t(rule.enabled ? "servicesGateway.editor.enabled" : "servicesGateway.paused")}</Badge>
            </div>
            {rule.legacyPrefix !== null && (
              <div className="flex items-start gap-1 text-xs text-muted">
                <code className="[overflow-wrap:anywhere] text-ink">{rule.legacyPrefix}</code>
                <GuideHoverCard topic="gatewayLegacyPrefix" facts={[]} />
                <span>{t("guide.gatewayLegacyPrefix.description")}</span>
              </div>
            )}
            {rule.domains.length > 0 ? (
              <ul className="divide-y divide-hairline">
                {rule.domains.map((domain) => {
                  const cert = certificates.get(domain) ?? null;
                  return (
                    <li key={domain} className="py-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <span className="font-mono text-xs [overflow-wrap:anywhere]">{domain}</span>
                        {rule.type === "host" && <CertificateCell cert={cert} />}
                      </div>
                      {rule.type === "host" && cert && <p className="text-xs text-muted [overflow-wrap:anywhere]">{cert.name}</p>}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-xs text-muted">{t("servicesGateway.anyHost")}</p>}
            {rule.type === "host" && (
              <div className="flex flex-wrap items-center gap-1">
                <Button asChild size="xs" variant="link"><Link to="/services/domains">{t("servicesGateway.cert.openDomains")}</Link></Button>
                <GuideHoverCard topic="gatewayReverseProxy" facts={[]} />
              </div>
            )}
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{t("servicesGateway.editor.defaultUpstream")}</h3>
            <UpstreamDetails policy={rule} />
          </section>
          {rule.pathGroups.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{t("servicesGateway.editor.pathGroups")}</h3>
              {rule.pathGroups.map((group) => (
                <Fragment key={group.prefix}>
                  <h4 className="flex flex-wrap items-center gap-2 border-t border-hairline pt-2">
                    <code className="text-xs [overflow-wrap:anywhere]">{group.prefix}</code>
                    <Badge>{t(`servicesGateway.rewrite.${group.rewriteMode}`)}</Badge>
                  </h4>
                  <UpstreamDetails policy={group} />
                </Fragment>
              ))}
            </section>
          )}
        </div>
      )}
    </ResponsiveDrawer>
  );
}
