import { useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, ChevronDown, ChevronUp, Globe, Pencil, Router, Server, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { cn } from "@/lib/utils";
import type {
  SecurityBlacklistEntry,
  SecurityNatV4Entry,
  SecurityNatV6Entry,
} from "./security-types";
import {
  collapseNatV4Pairs,
  resolveNatV4Target,
  resolveNatV6Targets,
  resolveWanLink,
  summarizeProtocols,
  type ResolvedTargetRef,
  type SecurityContextIndex,
} from "./security-workbench-model";

const PREVIEW_LIMIT = 5;
const ROW_GRID = "grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 sm:px-4";
const NAT_COLUMNS = "lg:grid-cols-[2rem_minmax(6rem,10rem)_minmax(0,min(25rem,43%))_minmax(9rem,1fr)_3.5rem]";
const BLACKLIST_COLUMNS = "lg:grid-cols-[2rem_minmax(6rem,10rem)_minmax(0,1fr)_3.5rem]";
const CHIP_CLASS = "inline-flex max-w-full min-w-0 items-center rounded-badge border px-1.5 py-0.5 font-mono text-[0.6875rem] leading-tight tabular-nums";

type RuleKind = "nat4" | "nat6" | "blacklist";

export function SecurityLedgerColumns({ kind }: { kind: RuleKind }) {
  const { t } = useTranslation();
  return (
    <div
      aria-hidden="true"
      className={cn(
        ROW_GRID,
        kind === "blacklist" ? BLACKLIST_COLUMNS : NAT_COLUMNS,
        "hidden border-b border-hairline bg-surface-subtle/60 py-1.5 text-[0.6875rem] font-medium text-muted lg:grid",
      )}
    >
      <span>{t("networkSecurity.columns.enabled")}</span>
      <span>{t("networkSecurity.columns.rule")}</span>
      <span>{t(`networkSecurity.columns.${kind}`)}</span>
      {kind !== "blacklist" ? <span className="pl-5">{t("networkSecurity.conduit.lanTarget")}</span> : null}
      <span className="text-center">{t("networkSecurity.columns.actions")}</span>
    </div>
  );
}

function ProtocolConduitPill({ l4Protocols }: { l4Protocols: readonly number[] }) {
  const { t } = useTranslation();
  const proto = summarizeProtocols(l4Protocols);

  if (proto.kind === "both") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-hairline bg-surface px-2 py-0.5 font-mono text-[0.6875rem] leading-tight font-semibold">
        <span className="text-tcp">{t("networkSecurity.common.tcp")}</span>
        <span className="text-hint">+</span>
        <span className="text-udp">{t("networkSecurity.common.udp")}</span>
      </span>
    );
  }
  if (proto.kind === "tcp") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-badge border border-tcp/25 bg-tcp/10 px-2 py-0.5 font-mono text-[0.6875rem] leading-tight font-semibold text-tcp">
        {t("networkSecurity.common.tcp")}
      </span>
    );
  }
  if (proto.kind === "udp") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-badge border border-udp/25 bg-udp/10 px-2 py-0.5 font-mono text-[0.6875rem] leading-tight font-semibold text-udp">
        {t("networkSecurity.common.udp")}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-badge border border-hairline bg-surface-subtle px-2 py-0.5 text-[0.6875rem] text-hint">
      {t("networkSecurity.common.noProtocol")}
    </span>
  );
}

function WanEntryPill({
  wanLinkId,
  context,
}: {
  wanLinkId: string | null;
  context: SecurityContextIndex;
}) {
  const { t } = useTranslation();
  const resolved = resolveWanLink(wanLinkId, context);

  const name = !wanLinkId
    ? t("networkSecurity.common.allWan")
    : resolved?.name ?? t("networkSecurity.common.unknownWan", { id: wanLinkId.slice(0, 8) });
  const label = resolved?.ifaceName && resolved.ifaceName !== name
    ? `${name} · ${resolved.ifaceName}`
    : name;

  return (
    <Tooltip content={label}>
      <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 text-xs leading-tight font-medium text-ink">
        <Globe className="size-3 shrink-0 text-download" strokeWidth={1.65} aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
    </Tooltip>
  );
}

function TargetChip({
  target,
  selectedTargetKey,
  onSelectTarget,
}: {
  target: ResolvedTargetRef;
  selectedTargetKey: string | null;
  onSelectTarget: (targetKey: string) => void;
}) {
  const { t } = useTranslation();

  if (target.kind === "unbound") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-control border border-dashed border-hairline px-2.5 py-1 text-xs text-hint">
        {t("networkSecurity.common.unboundTarget")}
      </span>
    );
  }

  const label =
    target.kind === "local"
      ? t("networkSecurity.common.routerLocal")
      : target.label
        ? target.label
        : target.unresolvedDeviceId
          ? t("networkSecurity.common.unknownDevice", { id: target.unresolvedDeviceId.slice(0, 8) })
          : target.address ?? target.key;

  const isSelected = selectedTargetKey === target.key;
  const showAddress = target.kind === "device" && target.address && target.address !== label;
  const filterLabel = t("networkSecurity.conduit.filterByTarget", {
    target: showAddress ? `${label} · ${target.address}` : label,
  });

  return (
    <Tooltip content={filterLabel}>
      <button
        type="button"
        aria-pressed={isSelected}
        onClick={() => onSelectTarget(target.key)}
        className={cn(
          "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-control border px-1.5 py-0.5 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent",
          isSelected
            ? "border-accent bg-accent-soft/80 text-ink ring-1 ring-accent/35"
            : "border-hairline bg-surface-subtle/60 text-ink hover:border-accent/50 hover:bg-surface-subtle",
        )}
      >
        {target.kind === "local" ? (
          <Router className="size-3.5 shrink-0 text-accent" strokeWidth={1.65} aria-hidden="true" />
        ) : target.kind === "device" ? (
          <DeviceIcon
            icon={target.deviceIcon ?? undefined}
            className={cn("size-3.5 shrink-0", target.online === false && "opacity-60")}
          />
        ) : (
          <Server className="size-3.5 shrink-0 text-muted" strokeWidth={1.65} aria-hidden="true" />
        )}

        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate font-medium",
              (target.kind === "ipv4" || target.kind === "ipv6") &&
                "font-mono text-xs",
            )}
          >
            {label}
          </span>
          {showAddress ? (
            <span className="block truncate font-mono text-[0.6875rem] leading-tight text-muted">
              {target.address}
            </span>
          ) : null}
        </span>

        {target.kind === "device" && target.online !== null ? (
          <StatusDot
            tone={target.online ? "healthy" : "hint"}
            size="sm"
            label={t(target.online ? "networkSecurity.common.online" : "networkSecurity.common.offline")}
          />
        ) : null}
      </button>
    </Tooltip>
  );
}

function PortChip({ label, translated }: { label: string; translated?: boolean }) {
  return (
    <span className={cn(
      CHIP_CLASS,
      translated ? "border-accent/30 bg-accent-soft/50 text-accent" : "border-hairline bg-surface-subtle text-ink",
    )}>
      <span className="truncate">{label}</span>
    </span>
  );
}

function ExpandChips({
  expanded,
  label,
  hiddenCount,
  onClick,
}: {
  expanded: boolean;
  label: string;
  hiddenCount?: number;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={expanded}
        onClick={onClick}
        className="inline-flex shrink-0 cursor-pointer items-center rounded-badge border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] leading-tight text-muted hover:border-accent/40 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
      >
        {expanded ? (
          <ChevronUp className="size-3" aria-hidden="true" />
        ) : hiddenCount ? `+${hiddenCount}` : (
          <ChevronDown className="size-3" aria-hidden="true" />
        )}
      </button>
    </Tooltip>
  );
}

function RuleLedgerRow({
  kind,
  config,
  slot,
  busy,
  highlighted,
  portMode,
  conduit,
  targets,
  details,
  onToggle,
  onEdit,
  onDelete,
}: {
  kind: RuleKind;
  config: { enable: boolean; remark: string; name?: string | null };
  slot: string;
  busy: boolean;
  highlighted?: boolean;
  portMode?: "all" | "ports";
  conduit: ReactNode;
  targets?: ReactNode;
  details?: ReactNode;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const name = config.remark.trim() || config.name?.trim() || t("networkSecurity.common.untitledRule");
  const editLabel = `${t("networkSecurity.common.edit")} · ${name}`;
  const deleteLabel = `${t("networkSecurity.common.delete")} · ${name}`;

  return (
    <article
      data-slot={slot}
      data-enabled={config.enable ? "true" : "false"}
      data-highlighted={highlighted ? "true" : undefined}
      data-port-mode={portMode}
      className={cn(
        "min-w-0 transition-colors",
        highlighted ? "bg-accent-soft/35" : "hover:bg-surface-subtle/45",
      )}
    >
      <div className={cn(
        ROW_GRID,
        kind === "blacklist" ? BLACKLIST_COLUMNS : NAT_COLUMNS,
        "min-h-12 gap-y-1.5 py-2 lg:py-1.5",
      )}>
        <Switch
          size="sm"
          checked={config.enable}
          disabled={busy}
          aria-label={`${t("networkSecurity.common.toggleEnable")} · ${name}`}
          onCheckedChange={onToggle}
        />
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <Tooltip content={name}>
            <h3 className={cn(
              "max-w-full min-w-0 truncate text-[0.8125rem] font-semibold",
              config.enable ? "text-ink" : "text-muted",
            )}>
              {name}
            </h3>
          </Tooltip>
          {!config.enable ? (
            <Badge variant="neutral" size="sm">{t("networkSecurity.common.disabled")}</Badge>
          ) : null}
        </div>
        <div className="col-span-full row-start-2 flex min-w-0 flex-wrap items-center gap-1 lg:col-span-1 lg:row-start-auto">
          {conduit}
        </div>
        {targets ? (
          <div className="col-span-full row-start-3 flex min-w-0 items-center gap-1.5 lg:col-span-1 lg:row-start-auto">
            <ArrowRight className="size-3.5 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">{targets}</div>
          </div>
        ) : null}
        <div className={cn(
          "col-start-3 row-start-1 flex items-center justify-end",
          kind === "blacklist" ? "lg:col-start-4" : "lg:col-start-5",
        )}>
          <Tooltip content={editLabel}>
            <Button type="button" variant="ghost" size="icon-sm" disabled={busy} aria-label={editLabel} onClick={onEdit}>
              <Pencil className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
            </Button>
          </Tooltip>
          <ConfirmDialog
            triggerTooltip={deleteLabel}
            title={t(`networkSecurity.confirmDelete.${kind}Title`)}
            description={t(`networkSecurity.confirmDelete.${kind}Desc`, { name })}
            confirmLabel={t("networkSecurity.confirmDelete.confirm")}
            onConfirm={onDelete}
            trigger={
              <Button type="button" variant="ghost" size="icon-sm" disabled={busy} aria-label={deleteLabel}>
                <Trash2 className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
              </Button>
            }
          />
        </div>
      </div>
      {details}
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
  entry, context, selectedTargetKey, busy, onToggleEnable, onEdit, onDelete, onSelectTarget,
}: RuleActions<SecurityNatV4Entry> & TargetActions) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const { config, pairs, wanLinkId } = entry;
  const spans = collapseNatV4Pairs(pairs);
  const hiddenCount = Math.max(0, spans.length - PREVIEW_LIMIT);
  const hasRanges = spans.some((span) => span.count > 1);
  const target = resolveNatV4Target(config.lan_target, context);

  return (
    <RuleLedgerRow
      kind="nat4"
      slot="nat-v4-card"
      config={config}
      busy={busy}
      highlighted={selectedTargetKey === target.key}
      onToggle={() => onToggleEnable(entry)}
      onEdit={() => onEdit(entry)}
      onDelete={() => onDelete(entry)}
      conduit={
        <>
          <WanEntryPill wanLinkId={wanLinkId} context={context} />
          <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
          <ProtocolConduitPill l4Protocols={config.l4_protocols} />
          {spans.slice(0, PREVIEW_LIMIT).map((span) => (
            <PortChip
              key={`${span.wanStart}-${span.wanEnd}-${span.lanStart}`}
              label={span.translated ? `${span.wanLabel} → ${span.lanLabel}` : span.wanLabel}
              translated={span.translated}
            />
          ))}
          {!spans.length ? <span className="text-xs text-hint">{t("networkSecurity.conduit.noPorts")}</span> : null}
          {hiddenCount > 0 || hasRanges ? (
            <ExpandChips
              expanded={expanded}
              label={expanded
                ? t("networkSecurity.conduit.hideExpandedPairs")
                : t("networkSecurity.conduit.showExpandedPairs", { count: pairs.length })}
              hiddenCount={hiddenCount}
              onClick={() => setExpanded(!expanded)}
            />
          ) : null}
        </>
      }
      targets={<TargetChip target={target} selectedTargetKey={selectedTargetKey} onSelectTarget={onSelectTarget} />}
      details={expanded ? (
        <div className="flex flex-wrap gap-1 border-t border-hairline bg-surface-subtle/35 px-3 py-2 sm:px-4 lg:pl-14">
          {pairs.map(({ wan_port, lan_port }) => (
            <PortChip
              key={`${wan_port}-${lan_port}`}
              label={wan_port === lan_port ? String(wan_port) : `${wan_port} → ${lan_port}`}
              translated={wan_port !== lan_port}
            />
          ))}
        </div>
      ) : null}
    />
  );
}

export function NatV6ConduitCard({
  entry, context, selectedTargetKey, busy, onToggleEnable, onEdit, onDelete, onSelectTarget,
}: RuleActions<SecurityNatV6Entry> & TargetActions) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const { config, ports, wanLinkId } = entry;
  const targets = resolveNatV6Targets(config.lan_target, context);
  const isAllPorts = ports === "all";
  const allowedPorts = isAllPorts ? [] : ports;
  const hiddenCount = Math.max(0, allowedPorts.length - PREVIEW_LIMIT);

  return (
    <RuleLedgerRow
      kind="nat6"
      slot="nat-v6-card"
      config={config}
      busy={busy}
      portMode={isAllPorts ? "all" : "ports"}
      highlighted={targets.some((target) => target.key === selectedTargetKey)}
      onToggle={() => onToggleEnable(entry)}
      onEdit={() => onEdit(entry)}
      onDelete={() => onDelete(entry)}
      conduit={
        <>
          <WanEntryPill wanLinkId={wanLinkId} context={context} />
          <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
          <ProtocolConduitPill l4Protocols={config.l4_protocols} />
          {isAllPorts ? (
            <Tooltip content={t("networkSecurity.conduit.allPortsTooltip")}>
              <Badge variant="warn" size="sm">
                <AlertTriangle className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                {t("networkSecurity.conduit.allPortsBadge")}
              </Badge>
            </Tooltip>
          ) : (
            <>
              {(expanded ? allowedPorts : allowedPorts.slice(0, PREVIEW_LIMIT)).map((port) => (
                <PortChip key={port} label={String(port)} />
              ))}
              {!allowedPorts.length ? <span className="text-xs text-hint">{t("networkSecurity.conduit.noPorts")}</span> : null}
              {hiddenCount > 0 ? (
                <ExpandChips
                  expanded={expanded}
                  label={t(expanded ? "networkSecurity.conduit.hideExpandedPairs" : "networkSecurity.conduit.morePorts", { count: hiddenCount })}
                  hiddenCount={hiddenCount}
                  onClick={() => setExpanded(!expanded)}
                />
              ) : null}
            </>
          )}
        </>
      }
      targets={targets.map((target) => (
        <TargetChip
          key={target.key}
          target={target}
          selectedTargetKey={selectedTargetKey}
          onSelectTarget={onSelectTarget}
        />
      ))}
    />
  );
}

export function BlacklistShieldCard({
  entry, busy, onToggleEnable, onEdit, onDelete,
}: RuleActions<SecurityBlacklistEntry>) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const { config, networks, geo } = entry;
  const sources = [
    ...networks.map((cidr) => ({ label: cidr, geo: false })),
    ...geo.map((item) => {
      const key = item.attribute_key ? `${item.key}@${item.attribute_key}` : item.key;
      const prefix = item.inverse ? `${t("networkSecurity.conduit.inversePrefix")} ` : "";
      return { label: `${prefix}${item.name}:${key}`, geo: true };
    }),
  ];
  const hiddenCount = Math.max(0, sources.length - PREVIEW_LIMIT);

  return (
    <RuleLedgerRow
      kind="blacklist"
      slot="firewall-blacklist-card"
      config={config}
      busy={busy}
      onToggle={() => onToggleEnable(entry)}
      onEdit={() => onEdit(entry)}
      onDelete={() => onDelete(entry)}
      conduit={
        <>
          {(expanded ? sources : sources.slice(0, PREVIEW_LIMIT)).map(({ label, geo: isGeo }) => (
            <Tooltip key={label} content={label}>
              <span className={cn(
                CHIP_CLASS,
                isGeo ? "border-dns-block/25 bg-dns-block/10 text-dns-block" : "border-hairline bg-surface-subtle text-ink",
              )}>
                <span className="truncate">{label}</span>
              </span>
            </Tooltip>
          ))}
          {!sources.length ? <span className="text-xs text-hint">{t("networkSecurity.conduit.emptySources")}</span> : null}
          {hiddenCount > 0 ? (
            <ExpandChips
              expanded={expanded}
              label={t(expanded ? "networkSecurity.conduit.hideSources" : "networkSecurity.conduit.moreSources", { count: hiddenCount })}
              hiddenCount={hiddenCount}
              onClick={() => setExpanded(!expanded)}
            />
          ) : null}
        </>
      }
    />
  );
}
