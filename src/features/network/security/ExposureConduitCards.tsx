import { useState, type ReactNode } from "react";
import { AlertTriangle, Pencil, Router, Server, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CellOverflow, CellTextList } from "@/components/ui/cells/cell-overflow";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { cn } from "@/lib/utils";
import type { SecurityBlacklistEntry, SecurityNatV4Entry, SecurityNatV6Entry } from "./security-types";
import {
  collapseNatV4Pairs,
  resolveNatV4Target,
  resolveNatV6Targets,
  resolveWanLink,
  summarizeProtocols,
  type ResolvedTargetRef,
  type SecurityContextIndex,
} from "./security-workbench-model";

const grid = "grid min-w-0 items-center gap-x-2 px-3 sm:gap-x-3 sm:px-4";
const natGrid = "grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem] @min-[42rem]/security:grid-cols-[2rem_minmax(9rem,1.55fr)_minmax(5rem,0.7fr)_3.5rem_minmax(7rem,1fr)_minmax(7rem,1fr)_3.5rem]";
const blacklistGrid = "grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem] @min-[42rem]/security:grid-cols-[2rem_minmax(9rem,1fr)_minmax(0,2fr)_3.5rem]";
const natPorts = "col-start-2 row-start-2 @min-[42rem]/security:col-span-1 @min-[42rem]/security:col-start-5 @min-[42rem]/security:row-start-1";

type RuleKind = "nat4" | "nat6" | "blacklist";

export function SecurityLedgerColumns({ kind }: { kind: RuleKind }) {
  const { t } = useTranslation();
  return (
    <div aria-hidden="true" className={cn(
      grid, kind === "blacklist" ? blacklistGrid : natGrid,
      "hidden border-b border-hairline bg-surface-subtle/45 py-1.5 text-xs text-muted @min-[42rem]/security:grid",
    )}>
      <span>{t("networkSecurity.columns.enabled")}</span>
      <span>{t("networkSecurity.columns.rule")}</span>
      {kind === "blacklist" ? <span>{t("networkSecurity.columns.blacklist")}</span> : (
        <>
          <span>{t("networkSecurity.columns.wan")}</span>
          <span>{t("networkSecurity.columns.protocol")}</span>
          <span>{t("networkSecurity.columns.ports")}</span>
          <span>{t("networkSecurity.conduit.lanTarget")}</span>
        </>
      )}
      <span className="text-right">{t("networkSecurity.columns.actions")}</span>
    </div>
  );
}

function ProtocolCell({ protocols }: { protocols: readonly number[] }) {
  const { t } = useTranslation();
  const { tcp, udp } = summarizeProtocols(protocols);
  return (
    <span className="min-w-0 whitespace-nowrap font-mono text-xs font-semibold">
      {tcp ? <span className="text-tcp">{t("networkSecurity.common.tcp")}</span> : null}
      {tcp && udp ? "·" : null}
      {udp ? <span className="text-udp">{t("networkSecurity.common.udp")}</span> : null}
      {!tcp && !udp ? <span className="text-muted">{t("networkSecurity.common.noProtocol")}</span> : null}
    </span>
  );
}

function WanCell({ id, context }: { id: string | null; context: SecurityContextIndex }) {
  const { t } = useTranslation();
  const wan = resolveWanLink(id, context);
  const name = id ? wan?.name ?? t("networkSecurity.common.unknownWan", { id: id.slice(0, 8) }) : t("networkSecurity.common.allWan");
  return (
    <div className="min-w-0 leading-tight">
      <div className="truncate font-medium">{name}</div>
      {wan && wan.ifaceName !== name ? <div className="hidden truncate font-mono text-muted @min-[42rem]/security:block">{wan.ifaceName}</div> : null}
    </div>
  );
}

function TargetCell({ target, selectedTargetKey, onSelectTarget, showIpLine = true }: {
  target: ResolvedTargetRef;
  showIpLine?: boolean;
  selectedTargetKey: string | null;
  onSelectTarget: (key: string) => void;
}) {
  const { t } = useTranslation();
  if (target.kind === "unbound") return <span className="text-muted">{t("networkSecurity.common.unboundTarget")}</span>;
  const label = target.kind === "local" ? t("networkSecurity.common.routerLocal")
    : target.label ?? target.address ?? t("networkSecurity.common.unknownDevice", { id: target.unresolvedDeviceId?.slice(0, 8) });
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
          <span className={cn("block truncate font-medium", label === target.address && "font-mono")}>{label}</span>
          {showAddress && showIpLine ? <span className="hidden truncate font-mono text-muted @min-[42rem]/security:block">{target.address}</span> : null}
        </span>
      </button>
    </Tooltip>
  );
}

function RuleLedgerRow({
  kind, config, slot, busy, highlighted, portMode, wan, protocols, ports, targets, onToggle, onEdit, onDelete,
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
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState(false);
  const name = config.remark.trim() || config.name?.trim() || t("networkSecurity.common.untitledRule");
  const editLabel = `${t("networkSecurity.common.edit")} · ${name}`;
  const blacklist = kind === "blacklist";
  return (
    <article
      data-slot={slot}
      data-enabled={config.enable ? "true" : "false"}
      data-highlighted={highlighted ? "true" : undefined}
      data-port-mode={portMode}
      className={cn(
        grid, blacklist ? blacklistGrid : natGrid,
        "min-h-14 gap-y-0.5 py-0.5 text-xs sm:py-1.5",
        highlighted ? "bg-accent-soft/35" : "hover:bg-surface-subtle/45",
      )}
    >
      <Switch size="sm" checked={config.enable} disabled={busy}
        aria-label={`${t("networkSecurity.common.toggleEnable")} · ${name}`} onCheckedChange={onToggle} />
      <Tooltip content={name}>
        <h3 className={cn(
          "min-w-0 text-[13px] leading-tight font-semibold [overflow-wrap:anywhere]",
          "col-span-2 @min-[42rem]/security:col-span-1",
          !config.enable && "text-muted",
        )}>{name}</h3>
      </Tooltip>
      {!blacklist ? (
        <>
          <div className="col-start-4 row-start-2 min-w-0 text-right @min-[42rem]/security:col-start-3 @min-[42rem]/security:row-start-1 @min-[42rem]/security:text-left">{wan}</div>
          <div className="col-start-1 row-start-2 text-[0.6875rem] @min-[42rem]/security:col-start-4 @min-[42rem]/security:row-start-1">{protocols}</div>
        </>
      ) : null}
      <div className={cn("min-w-0", blacklist
        ? "col-span-2 col-start-2 row-start-2 @min-[42rem]/security:col-span-1 @min-[42rem]/security:col-start-3 @min-[42rem]/security:row-start-1"
        : natPorts)}>
        {ports}
      </div>
      {!blacklist ? (
        <div className="col-start-3 row-start-2 min-w-0 @min-[42rem]/security:col-start-6 @min-[42rem]/security:row-start-1">{targets}</div>
      ) : null}
      <div className={cn("col-start-4 row-start-1 flex justify-end", !blacklist && "@min-[42rem]/security:col-start-7")}>
        <Tooltip content={editLabel}>
          <Button type="button" variant="ghost" size="icon-sm" disabled={busy} aria-label={editLabel} onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden="true" />
          </Button>
        </Tooltip>
        <RowActionMenu
          label={`${t("networkSecurity.columns.actions")} · ${name}`}
          disabled={busy}
          items={[{ id: "delete", label: t("networkSecurity.common.delete"), icon: Trash2, tone: "danger", onSelect: () => setDeleting(true) }]}
        />
      </div>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t(`networkSecurity.confirmDelete.${kind}Title`)}
        description={t(`networkSecurity.confirmDelete.${kind}Desc`, { name })}
        confirmLabel={t("networkSecurity.confirmDelete.confirm")}
        onConfirm={onDelete}
      />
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
  onSelectTarget: (targetKey: string) => void;
};

export function NatV4ConduitCard({
  entry, busy, onToggleEnable, onEdit, onDelete, context, ...targetActions
}: RuleActions<SecurityNatV4Entry> & TargetActions) {
  const { t } = useTranslation();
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
      ports={<CellTextList values={spans.map((span) => span.translated ? `${span.wanLabel}→${span.lanLabel}` : span.wanLabel)}
        limit={3} empty={t("networkSecurity.conduit.noPorts")} />}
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
  const shown = selected ? [selected, ...targets.filter((target) => target !== selected)] : targets;
  const allPorts = ports === "all";
  return (
    <RuleLedgerRow
      kind="nat6" slot="nat-v6-card" config={config} busy={busy} portMode={allPorts ? "all" : "ports"}
      highlighted={Boolean(selected)}
      onToggle={() => onToggleEnable(entry)} onEdit={() => onEdit(entry)} onDelete={() => onDelete(entry)}
      wan={<WanCell id={wanLinkId} context={context} />}
      protocols={<ProtocolCell protocols={config.l4_protocols} />}
      ports={allPorts ? (
        <Tooltip content={t("networkSecurity.conduit.allPortsTooltip")}>
          <Badge variant="warn" size="sm"><AlertTriangle className="size-3" aria-hidden="true" />{t("networkSecurity.columns.allPorts")}</Badge>
        </Tooltip>
      ) : <CellTextList values={ports.map(String)} limit={4} empty={t("networkSecurity.conduit.noPorts")} />}
      targets={(
        <div className="flex min-w-0 items-center gap-1">
          <div className="grid min-w-0 gap-0.5">
            {shown.slice(0, 2).map((target, index) => (
              <div key={target.key} className={cn("min-w-0", index === 1 && "hidden @min-[42rem]/security:block")}>
                <TargetCell target={target} showIpLine={shown.length === 1} {...targetActions} />
              </div>
            ))}
          </div>
          <div className="min-w-0 @min-[42rem]/security:hidden">
            <CellOverflow count={shown.length - 1}>
              <div className="grid gap-2">{shown.map((target) => <TargetCell key={target.key} target={target} {...targetActions} />)}</div>
            </CellOverflow>
          </div>
          <div className="hidden min-w-0 @min-[42rem]/security:block">
            <CellOverflow count={shown.length - 2}>
              <div className="grid gap-2">{shown.map((target) => <TargetCell key={target.key} target={target} {...targetActions} />)}</div>
            </CellOverflow>
          </div>
        </div>
      )}
    />
  );
}

export function BlacklistShieldCard({ entry, busy, onToggleEnable, onEdit, onDelete }: RuleActions<SecurityBlacklistEntry>) {
  const { t } = useTranslation();
  const { config, networks, geo } = entry;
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
      kind="blacklist" slot="firewall-blacklist-card" config={config} busy={busy}
      onToggle={() => onToggleEnable(entry)} onEdit={() => onEdit(entry)} onDelete={() => onDelete(entry)}
      ports={<CellTextList values={values} limit={3} empty={t("networkSecurity.conduit.emptySources")} />}
    />
  );
}
