import { ledgerText } from "@/components/ui/table";
import { ledgerGridRow } from "@/components/ui/ledger-frame";
import { useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, Pencil, Router, Server, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Badge } from "@/components/ui/badge";
import { CellOverflow, CellTextList } from "@/components/ui/cells/cell-overflow";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { cn } from "@/lib/utils";
import type { SecurityBlacklistEntry, SecurityNatV4Entry, SecurityNatV6Entry } from "./security-types";
import {
  collapseIpv6Ports,
  collapseNatV4Pairs,
  resolveNatV4Target,
  resolveNatV6Targets,
  resolveWanLink,
  summarizeProtocols,
  type ResolvedTargetRef,
  type SecurityContextIndex,
  type SecurityTabId,
} from "./security-workbench-model";

export const SECURITY_GRID =
  "min-w-0 items-center gap-x-2 grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)_auto] " +
  "@min-[42rem]/security:grid-cols-[2rem_minmax(6.5rem,1fr)_minmax(4rem,0.6fr)_4rem_minmax(9rem,1.2fr)_minmax(6.5rem,1fr)_3.75rem]";

type RuleKind = "nat4" | "nat6" | "blacklist";

export function SecurityLedgerColumns({
  tab,
  counts,
}: {
  tab: SecurityTabId;
  counts?: { nat4: number; nat6: number; blacklist: number };
}) {
  const { t } = useTranslation();
  const portFacts = counts
    ? tab === "nat6"
      ? [{ label: t("networkSecurity.tabs.nat6"), value: counts.nat6 }]
      : [
          { label: t("networkSecurity.tabs.nat4"), value: counts.nat4 },
          { label: t("networkSecurity.tabs.nat6"), value: counts.nat6 },
          ...(counts.blacklist > 0 ? [{ label: t("networkSecurity.tabs.blacklist"), value: counts.blacklist }] : []),
        ]
    : [];
  const blacklistFacts = counts ? [{ label: t("networkSecurity.tabs.blacklist"), value: counts.blacklist }] : [];
  return (
    <>
      <span>{t("networkSecurity.columns.enabled")}</span>
      <span>{t("networkSecurity.columns.rule")}</span>
      {tab === "blacklist" ? (
        <span className="@min-[42rem]/security:col-span-4">
          <GuideHoverCard topic="firewallBlacklist" facts={blacklistFacts}>
            {t("networkSecurity.columns.blacklist")}
          </GuideHoverCard>
        </span>
      ) : (
        <>
          <span>{t("networkSecurity.columns.wan")}</span>
          <span>{t("networkSecurity.columns.protocol")}</span>
          <span>
            <GuideHoverCard topic={tab === "nat6" ? "ipv6InboundAllow" : "staticNatExposure"} facts={portFacts}>
              {t("networkSecurity.columns.portsAndSources")}
            </GuideHoverCard>
          </span>
          <span>{t("networkSecurity.conduit.lanTarget")}</span>
        </>
      )}
      <span data-ledger-actions="">{t("networkSecurity.columns.actions")}</span>
    </>
  );
}

function ProtocolCell({ protocols }: { protocols: readonly number[] }) {
  const { t } = useTranslation();
  const { tcp, udp } = summarizeProtocols(protocols);
  return (
    <span className="flex flex-wrap items-center gap-0.5">
      {tcp && <span className="rounded-badge bg-tcp/10 px-1 font-mono text-[11px] text-tcp">{t("networkSecurity.common.tcp")}</span>}
      {udp && <span className="rounded-badge bg-udp/10 px-1 font-mono text-[11px] text-udp">{t("networkSecurity.common.udp")}</span>}
      {!tcp && !udp && <span className={ledgerText.detail}>{t("networkSecurity.common.noProtocol")}</span>}
    </span>
  );
}

function PortChips({ values }: { values: readonly { from: string; to?: string }[] }) {
  const { t } = useTranslation();
  if (!values.length) return <span className={ledgerText.detail}>{t("networkSecurity.conduit.noPorts")}</span>;

  function chip({ from, to }: (typeof values)[number], index: number) {
    return (
      <span key={index} className={cn(ledgerText.reading, "inline-flex max-w-full items-center gap-1 rounded-badge border border-hairline bg-surface px-1.5 py-px group-data-[enabled=false]/security-rule:text-muted")}>
        <span className={to ? "text-muted" : undefined}>{from}</span>
        {to ? <><ArrowRight className="size-3 shrink-0 text-hint" aria-hidden="true" /><span className="font-medium">{to}</span></> : null}
      </span>
    );
  }

  return (
    <div data-slot="security-port-chips" className="flex flex-wrap items-center gap-1">
      {values.slice(0, 3).map(chip)}
      <CellOverflow count={values.length - 3}>
        <div className="flex flex-wrap gap-1">{values.map(chip)}</div>
      </CellOverflow>
    </div>
  );
}

function WanCell({ id, context }: { id: string | null; context: SecurityContextIndex }) {
  const { t } = useTranslation();
  const wan = resolveWanLink(id, context);
  const name = id ? wan?.name ?? t("networkSecurity.common.unknownWan", { id: id.slice(0, 8) }) : t("networkSecurity.common.allWan");
  return (
    <div className="min-w-0 leading-tight">
      <div className={cn("truncate", ledgerText.detail)}>{name}</div>
      {wan && wan.ifaceName !== name ? <div className={cn("hidden truncate @min-[42rem]/security:block", ledgerText.secondaryReading)}>{wan.ifaceName}</div> : null}
    </div>
  );
}

function targetLabel(target: ResolvedTargetRef, t: ReturnType<typeof useTranslation>["t"]) {
  return target.kind === "unbound" ? t("networkSecurity.common.unboundTarget")
    : target.kind === "local" ? t("networkSecurity.common.routerLocal")
    : target.label ?? target.address ?? t("networkSecurity.common.unknownDevice", { id: target.unresolvedDeviceId?.slice(0, 8) });
}

function TargetCell({ target, selectedTargetKey, onSelectTarget, showIpLine = true }: {
  target: ResolvedTargetRef;
  showIpLine?: boolean;
  selectedTargetKey: string | null;
  onSelectTarget: (key: string) => void;
}) {
  const { t } = useTranslation();
  if (target.kind === "unbound") return <span className="text-muted">{t("networkSecurity.common.unboundTarget")}</span>;
  const label = targetLabel(target, t);
  const showAddress = Boolean(target.address && target.address !== label);
  const selected = selectedTargetKey === target.key;
  return (
    <Tooltip content={showAddress ? `${label} · ${target.address}` : label}>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={t("networkSecurity.conduit.filterByTarget", { target: label })}
        onClick={() => onSelectTarget(target.key)}
        className={cn(
          "flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-left leading-tight outline-accent hover:text-accent focus-visible:outline-2",
          selected && "text-accent",
        )}
      >
        {target.kind === "local" ? <Router className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
          : target.kind === "device" ? <DeviceIcon icon={target.deviceIcon ?? undefined} className="size-3.5 shrink-0" />
          : <Server className="size-3.5 shrink-0 text-muted" aria-hidden="true" />}
        <span className="min-w-0">
          <span className={cn("block truncate", label === target.address ? ledgerText.secondaryReading : ledgerText.detail)}>{label}</span>
          {showAddress && showIpLine ? <span className={cn("hidden truncate @min-[42rem]/security:block", ledgerText.secondaryReading)}>{target.address}</span> : null}
        </span>
      </button>
    </Tooltip>
  );
}

function RuleLedgerRow({
  kind, config, slot, busy, highlighted, portMode, wan, protocols, ports, targets, mixedView, affectedTargets, onToggle, onEdit, onDelete,
}: {
  kind: RuleKind;
  config: { enable: boolean; remark: string; name?: string | null };
  slot: string;
  busy: boolean;
  highlighted?: boolean;
  portMode?: "all" | "ports";
  wan?: ReactNode;
  protocols?: ReactNode;
  ports: ReactNode;
  targets?: ReactNode;
  mixedView?: boolean;
  affectedTargets?: readonly ResolvedTargetRef[];
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState(false);
  const name = config.remark.trim() || config.name?.trim() || t("networkSecurity.common.untitledRule");
  const blacklist = kind === "blacklist";
  return (
    <article
      data-slot={slot}
      data-ledger-row=""
      data-enabled={config.enable ? "true" : "false"}
      data-highlighted={highlighted ? "true" : undefined}
      data-port-mode={portMode}
      className={cn(
        SECURITY_GRID, ledgerGridRow, "grid",
        "group/security-rule py-2 text-xs @min-[42rem]/security:py-1.5",
        highlighted && "bg-accent-soft/35",
      )}
    >
      <Switch size="sm" checked={config.enable} disabled={busy}
        aria-label={`${t("networkSecurity.common.toggleEnable")} · ${name}`} onCheckedChange={onToggle} />
      <div className="col-span-2 grid min-w-0 gap-0.5 @min-[42rem]/security:col-span-1">
        <Tooltip content={name}>
          <h3 className={cn("truncate leading-tight", ledgerText.name, !config.enable && "text-muted")}>
            {name}
          </h3>
        </Tooltip>
        <p className={cn("truncate leading-tight", ledgerText.detail)}>{t(`networkSecurity.tabs.${kind}`)}</p>
      </div>
      {!blacklist ? (
        <>
          <div className="col-start-2 row-start-2 min-w-0 truncate @min-[42rem]/security:col-start-3 @min-[42rem]/security:row-start-1">{wan}</div>
          <div className="col-start-1 row-start-2 text-[0.6875rem] @min-[42rem]/security:col-start-4 @min-[42rem]/security:row-start-1">{protocols}</div>
        </>
      ) : null}
      <div className={cn(
        "min-w-0",
        blacklist ? "col-span-3 col-start-2 row-start-2 @min-[42rem]/security:row-start-1"
          : "col-span-full row-start-3 mt-1 @min-[42rem]/security:col-span-1 @min-[42rem]/security:col-start-5 @min-[42rem]/security:row-start-1 @min-[42rem]/security:mt-0",
        blacklist && (mixedView ? "@min-[42rem]/security:col-span-2 @min-[42rem]/security:col-start-5"
          : "@min-[42rem]/security:col-span-4 @min-[42rem]/security:col-start-3"),
      )}>
        {ports}
      </div>
      {!blacklist ? (
        <div className="col-span-2 col-start-3 row-start-2 min-w-0 @min-[42rem]/security:col-span-1 @min-[42rem]/security:col-start-6 @min-[42rem]/security:row-start-1">{targets}</div>
      ) : null}
      <div data-ledger-actions="" className="col-start-4 row-start-1 flex items-center justify-end gap-0.5 @min-[42rem]/security:col-start-7">
        <Tooltip content={t("networkSecurity.common.edit")}>
          <Button type="button" size="icon-sm" variant="ghost" disabled={busy}
            aria-label={t("networkSecurity.common.edit")} data-action="edit-security-rule" onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden="true" />
          </Button>
        </Tooltip>
        <RowActionMenu
          label={`${t("networkSecurity.columns.actions")} · ${name}`}
          disabled={busy}
          items={[
            { id: "delete", label: t("networkSecurity.common.delete"), icon: Trash2, tone: "danger", onSelect: () => setDeleting(true) },
          ]}
        />
      </div>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t(`networkSecurity.confirmDelete.${kind}Title`)}
        description={t(`networkSecurity.confirmDelete.${kind}Desc`, { name })}
        confirmLabel={t("networkSecurity.confirmDelete.confirm")}
        onConfirm={onDelete}
      >
        {affectedTargets && affectedTargets.length > 1 && <div className="space-y-1 text-sm">
          <p className="font-medium">{t("networkSecurity.confirmDelete.affectedTargets")}</p>
          <ul className="list-inside list-disc text-muted">
            {affectedTargets.map((target) => <li key={target.key}>{targetLabel(target, t)}</li>)}
          </ul>
        </div>}
      </ConfirmDialog>
    </article>
  );
}

type RuleActions<Entry> = {
  entry: Entry;
  busy: boolean;
  onToggleEnable: (entry: Entry) => void;
  onEdit: (entry: Entry) => void;
  onDelete: (entry: Entry) => void;
};

type TargetActions = {
  context: SecurityContextIndex;
  selectedTargetKey: string | null;
  groupTargetKey?: string;
  onSelectTarget: (targetKey: string) => void;
};

export function NatV4ConduitCard({
  entry, busy, onToggleEnable, onEdit, onDelete, context, ...targetActions
}: RuleActions<SecurityNatV4Entry> & TargetActions) {
  const { config, pairs, wanLinkId } = entry;
  const spans = collapseNatV4Pairs(pairs);
  const target = resolveNatV4Target(config.lan_target, context);
  return (
    <RuleLedgerRow
      kind="nat4" slot="nat-v4-card" config={config} busy={busy}
      highlighted={targetActions.selectedTargetKey === target.key}
      onToggle={() => onToggleEnable(entry)} onEdit={() => onEdit(entry)} onDelete={() => onDelete(entry)}
      wan={<WanCell id={wanLinkId} context={context} />}
      protocols={<ProtocolCell protocols={config.l4_protocols} />}
      ports={<PortChips values={spans.map((span) => ({ from: span.wanLabel, to: span.translated ? span.lanLabel : undefined }))} />}
      targets={<TargetCell target={target} {...targetActions} />}
    />
  );
}

export function NatV6ConduitCard({
  entry, busy, onToggleEnable, onEdit, onDelete, context, ...targetActions
}: RuleActions<SecurityNatV6Entry> & TargetActions) {
  const { t } = useTranslation();
  const { config, ports, wanLinkId } = entry;
  const targets = resolveNatV6Targets(config.lan_target, context);
  const selected = targets.find((target) => target.key === targetActions.selectedTargetKey);
  const groupTarget = targets.find((target) => target.key === targetActions.groupTargetKey);
  const first = groupTarget ?? selected;
  const shown = first ? [first, ...targets.filter((target) => target !== first)] : targets;
  const allPorts = ports === "all";
  const showShared = Boolean(first) && targets.length > 1;
  return (
    <RuleLedgerRow
      kind="nat6" slot="nat-v6-card" config={config} busy={busy} portMode={allPorts ? "all" : "ports"}
      highlighted={Boolean(selected)} affectedTargets={targets}
      onToggle={() => onToggleEnable(entry)} onEdit={() => onEdit(entry)} onDelete={() => onDelete(entry)}
      wan={<WanCell id={wanLinkId} context={context} />}
      protocols={<ProtocolCell protocols={config.l4_protocols} />}
      ports={allPorts ? (
        <GuideHoverCard topic="ipv6AllPorts" facts={[]}>
          <Badge variant="warn" size="sm"><AlertTriangle className="size-3" aria-hidden="true" />{t("networkSecurity.columns.allPorts")}</Badge>
        </GuideHoverCard>
      ) : <PortChips values={collapseIpv6Ports(ports).map((from) => ({ from }))} />}
      targets={(
        <div className="flex min-w-0 items-center gap-1">
          <div className="grid min-w-0 gap-0.5">
            {shown.slice(0, showShared ? 1 : 2).map((target, index) => (
              <div key={target.key} className={cn("min-w-0", index === 1 && "hidden @min-[42rem]/security:block")}>
                <TargetCell target={target} showIpLine={shown.length === 1} {...targetActions} />
              </div>
            ))}
            {showShared && <span className="text-[11px] text-muted">{t("networkSecurity.conduit.sharedTargets", { count: targets.length })}</span>}
          </div>
          <div className="min-w-0 @min-[42rem]/security:hidden">
            <CellOverflow count={shown.length - 1}>
              <div className="grid gap-2">{shown.map((target) => <TargetCell key={target.key} target={target} {...targetActions} />)}</div>
            </CellOverflow>
          </div>
          <div className="hidden min-w-0 @min-[42rem]/security:block">
            <CellOverflow count={shown.length - (showShared ? 1 : 2)}>
              <div className="grid gap-2">{shown.map((target) => <TargetCell key={target.key} target={target} {...targetActions} />)}</div>
            </CellOverflow>
          </div>
        </div>
      )}
    />
  );
}

export function BlacklistShieldCard({
  entry, busy, mixedView, onToggleEnable, onEdit, onDelete,
}: RuleActions<SecurityBlacklistEntry> & { mixedView: boolean }) {
  const { t } = useTranslation();
  const { config, networks, geo } = entry;
  const inverted = geo.some((item) => item.inverse);
  const values = [
    ...networks,
    ...geo.map((item) => {
      const attr = item.attribute_key ? `@${item.attribute_key}` : "";
      const prefix = item.inverse ? `${t("networkSecurity.conduit.inversePrefix")} ` : "";
      return `${prefix}${item.name}:${item.key}${attr}`;
    }),
  ];
  return (
    <RuleLedgerRow
      kind="blacklist" slot="firewall-blacklist-card" config={config} busy={busy} mixedView={mixedView}
      onToggle={() => onToggleEnable(entry)} onEdit={() => onEdit(entry)} onDelete={() => onDelete(entry)}
      ports={<div className="grid gap-1">
        <CellTextList values={values} limit={3} empty={t("networkSecurity.conduit.emptySources")} />
        {inverted && <span className="text-[11px] text-warn">{t("networkSecurity.conduit.unsupportedInverse")}</span>}
      </div>}
    />
  );
}
