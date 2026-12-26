import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Globe,
  Pencil,
  Router,
  Server,
  ShieldBan,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { StatusDot } from "@/components/ui/status-dot";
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

const MAX_INLINE_V6_PORTS = 8;

function RuleEnableSwitch({
  checked,
  disabled,
  ariaLabel,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-accent" : "bg-hairline",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none block size-3.5 rounded-full bg-surface shadow-control transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}

function ProtocolConduitPill({ l4Protocols }: { l4Protocols: readonly number[] }) {
  const { t } = useTranslation();
  const proto = summarizeProtocols(l4Protocols);

  if (proto.kind === "both") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-hairline bg-surface px-2 py-0.5 font-mono text-[0.6875rem] font-semibold">
        <span className="text-tcp">{t("networkSecurity.common.tcp")}</span>
        <span className="text-hint">+</span>
        <span className="text-udp">{t("networkSecurity.common.udp")}</span>
      </span>
    );
  }
  if (proto.kind === "tcp") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-badge border border-tcp/25 bg-tcp/10 px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-tcp">
        {t("networkSecurity.common.tcp")}
      </span>
    );
  }
  if (proto.kind === "udp") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-badge border border-udp/25 bg-udp/10 px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-udp">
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

  if (!wanLinkId) {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-hairline bg-surface-subtle/75 px-2 py-1 text-xs font-medium text-ink">
        <Globe className="size-3.5 shrink-0 text-accent" strokeWidth={1.65} aria-hidden="true" />
        <span className="truncate">{t("networkSecurity.common.allWan")}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-hairline bg-surface-subtle/75 px-2 py-1 text-xs font-medium text-ink">
      <Globe className="size-3.5 shrink-0 text-download" strokeWidth={1.65} aria-hidden="true" />
      <span className="truncate">
        {resolved
          ? resolved.name
          : t("networkSecurity.common.unknownWan", { id: wanLinkId.slice(0, 8) })}
      </span>
      {resolved?.ifaceName && resolved.ifaceName !== resolved.name ? (
        <span className="shrink-0 font-mono text-[0.6875rem] text-hint">
          {resolved.ifaceName}
        </span>
      ) : null}
    </span>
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

  return (
    <Tooltip content={t("networkSecurity.conduit.filterByTarget", { target: label })}>
      <button
        type="button"
        onClick={() => onSelectTarget(target.key)}
        className={cn(
          "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-control border px-2.5 py-1 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent",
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
                "font-mono text-[0.75rem] [overflow-wrap:anywhere] whitespace-normal",
            )}
          >
            {label}
          </span>
          {target.kind === "device" && target.address ? (
            <span className="block truncate font-mono text-[0.6875rem] text-hint">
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

export function NatV4ConduitCard({
  entry,
  context,
  selectedTargetKey,
  busy,
  onToggleEnable,
  onEdit,
  onDelete,
  onSelectTarget,
}: {
  entry: SecurityNatV4Entry;
  context: SecurityContextIndex;
  selectedTargetKey: string | null;
  busy: boolean;
  onToggleEnable: (entry: SecurityNatV4Entry) => void;
  onEdit: (entry: SecurityNatV4Entry) => void;
  onDelete: (entry: SecurityNatV4Entry) => void;
  onSelectTarget: (targetKey: string) => void;
}) {
  const { t } = useTranslation();
  const [expandedPairs, setExpandedPairs] = useState(false);

  const { config, pairs, wanLinkId } = entry;
  const spans = collapseNatV4Pairs(pairs);
  const translatedSpans = spans.filter((s) => s.translated);
  const hasCollapsedRange = spans.some((s) => s.count > 1);
  const resolvedTarget = resolveNatV4Target(config.lan_target, context);
  const isTargetHighlighted = selectedTargetKey !== null && resolvedTarget.key === selectedTargetKey;
  const displayName = config.remark.trim() || config.name?.trim() || t("networkSecurity.common.untitledRule");

  return (
    <article
      data-slot="nat-v4-card"
      data-enabled={config.enable ? "true" : "false"}
      data-highlighted={isTargetHighlighted ? "true" : undefined}
      className={cn(
        "rounded-card border bg-surface transition-colors",
        isTargetHighlighted
          ? "border-accent bg-accent-soft/15 ring-1 ring-accent/25"
          : "border-hairline hover:border-muted/35",
        !config.enable && "opacity-70",
      )}
    >
      {/* Top Rule Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/80 px-3.5 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <StatusDot
            tone={config.enable ? "healthy" : "hint"}
            size="md"
            label={t(config.enable ? "networkSecurity.common.enabled" : "networkSecurity.common.disabled")}
          />
          <h3 className="min-w-0 truncate text-[0.8125rem] font-semibold text-ink">
            {displayName}
          </h3>
          {!config.enable ? (
            <Badge variant="neutral" size="sm">
              {t("networkSecurity.common.disabled")}
            </Badge>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <RuleEnableSwitch
            checked={config.enable}
            disabled={busy}
            ariaLabel={`${t("networkSecurity.common.toggleEnable")} · ${displayName}`}
            onToggle={() => onToggleEnable(entry)}
          />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => onEdit(entry)}
          >
            <Pencil className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
            <span className="hidden sm:inline">{t("networkSecurity.common.edit")}</span>
          </Button>
          <ConfirmDialog
            title={t("networkSecurity.confirmDelete.nat4Title")}
            description={t("networkSecurity.confirmDelete.nat4Desc", { name: displayName })}
            confirmLabel={t("networkSecurity.confirmDelete.confirm")}
            onConfirm={() => onDelete(entry)}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                aria-label={`${t("networkSecurity.common.delete")} · ${displayName}`}
              >
                <Trash2 className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
              </Button>
            }
          />
        </div>
      </div>

      {/* Cross-Section Visual Conduit: WAN Entry ──[TCP/UDP · Ports]──→ Internal Target */}
      <div className="grid grid-cols-1 items-center gap-3 px-3.5 py-3 sm:px-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.05fr)_minmax(0,1.15fr)]">
        {/* Left: WAN Entry + External Ports */}
        <div className="min-w-0 space-y-1.5">
          <div className="text-[0.6875rem] font-medium text-hint">
            {t("networkSecurity.conduit.wanEntry")}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <WanEntryPill wanLinkId={wanLinkId} context={context} />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {spans.length === 0 ? (
              <span className="text-xs text-hint">{t("networkSecurity.conduit.noPorts")}</span>
            ) : (
              spans.map((span) => (
                <span
                  key={`${span.wanStart}-${span.wanEnd}-${span.lanStart}`}
                  className={cn(
                    "inline-flex items-center rounded-badge border px-1.5 py-0.5 font-mono text-xs tabular-nums",
                    span.translated
                      ? "border-accent/30 bg-accent-soft/50 text-accent"
                      : "border-hairline bg-surface-subtle text-ink",
                  )}
                >
                  {span.wanLabel}
                </span>
              ))
            )}
          </div>
        </div>

        {/* Center: Protocol + Directional Translation Conduit */}
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="hidden h-px flex-1 bg-hairline md:block" />
            <ProtocolConduitPill l4Protocols={config.l4_protocols} />
            <span aria-hidden="true" className="hidden h-px flex-1 bg-hairline md:block" />
            <ArrowRight className="size-3.5 shrink-0 text-muted" strokeWidth={1.8} aria-hidden="true" />
          </div>

          {translatedSpans.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 md:justify-center">
              {translatedSpans.map((span) => (
                <span
                  key={`tr-${span.wanStart}-${span.lanStart}`}
                  className="inline-flex items-center gap-1 rounded-badge bg-accent-soft/65 px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium text-accent tabular-nums"
                >
                  <ArrowLeftRight className="size-2.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>{span.pairLabel}</span>
                </span>
              ))}
            </div>
          ) : (
            <div className="text-[0.6875rem] text-hint md:text-center">
              {t("networkSecurity.conduit.directMap")}
            </div>
          )}

          {hasCollapsedRange ? (
            <div className="flex md:justify-center">
              <button
                type="button"
                onClick={() => setExpandedPairs((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-badge px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              >
                {expandedPairs ? (
                  <ChevronUp className="size-3" aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-3" aria-hidden="true" />
                )}
                <span>
                  {expandedPairs
                    ? t("networkSecurity.conduit.hideExpandedPairs")
                    : t("networkSecurity.conduit.showExpandedPairs", { count: pairs.length })}
                </span>
              </button>
            </div>
          ) : null}
        </div>

        {/* Right: Internal LAN Target */}
        <div className="min-w-0 space-y-1.5 md:text-right">
          <div className="text-[0.6875rem] font-medium text-hint">
            {t("networkSecurity.conduit.lanTarget")}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
            <TargetChip
              target={resolvedTarget}
              selectedTargetKey={selectedTargetKey}
              onSelectTarget={onSelectTarget}
            />
          </div>
        </div>
      </div>

      {/* Expandable Full Pair List when ranges are collapsed */}
      {expandedPairs ? (
        <div className="border-t border-hairline/80 bg-surface-subtle/35 px-3.5 py-2.5 sm:px-4">
          <div className="flex flex-wrap gap-1.5">
            {pairs.map((pair) => (
              <span
                key={`${pair.wan_port}-${pair.lan_port}`}
                className="rounded-badge border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted tabular-nums"
              >
                {pair.wan_port === pair.lan_port
                  ? `${pair.wan_port}`
                  : `${pair.wan_port} -> ${pair.lan_port}`}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function NatV6ConduitCard({
  entry,
  context,
  selectedTargetKey,
  busy,
  onToggleEnable,
  onEdit,
  onDelete,
  onSelectTarget,
}: {
  entry: SecurityNatV6Entry;
  context: SecurityContextIndex;
  selectedTargetKey: string | null;
  busy: boolean;
  onToggleEnable: (entry: SecurityNatV6Entry) => void;
  onEdit: (entry: SecurityNatV6Entry) => void;
  onDelete: (entry: SecurityNatV6Entry) => void;
  onSelectTarget: (targetKey: string) => void;
}) {
  const { t } = useTranslation();
  const [showAllPortsList, setShowAllPortsList] = useState(false);

  const { config, ports, wanLinkId } = entry;
  const isAllPorts = ports === "all";
  const resolvedTargets = resolveNatV6Targets(config.lan_target, context);
  const isTargetHighlighted =
    selectedTargetKey !== null && resolvedTargets.some((item) => item.key === selectedTargetKey);
  const displayName = config.remark.trim() || config.name?.trim() || t("networkSecurity.common.untitledRule");

  const discretePorts = isAllPorts ? [] : ports;
  const visiblePorts = showAllPortsList
    ? discretePorts
    : discretePorts.slice(0, MAX_INLINE_V6_PORTS);
  const hiddenPortCount = Math.max(0, discretePorts.length - visiblePorts.length);

  return (
    <article
      data-slot="nat-v6-card"
      data-enabled={config.enable ? "true" : "false"}
      data-port-mode={isAllPorts ? "all" : "ports"}
      data-highlighted={isTargetHighlighted ? "true" : undefined}
      className={cn(
        "rounded-card border bg-surface transition-colors",
        isTargetHighlighted
          ? "border-accent bg-accent-soft/15 ring-1 ring-accent/25"
          : isAllPorts && config.enable
            ? "border-warn/45 bg-warn-soft/15"
            : "border-hairline hover:border-muted/35",
        !config.enable && "opacity-70",
      )}
    >
      {/* Top Rule Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/80 px-3.5 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <StatusDot
            tone={config.enable ? (isAllPorts ? "warn" : "healthy") : "hint"}
            size="md"
            pulse={config.enable && isAllPorts}
            label={t(config.enable ? "networkSecurity.common.enabled" : "networkSecurity.common.disabled")}
          />
          <h3 className="min-w-0 truncate text-[0.8125rem] font-semibold text-ink">
            {displayName}
          </h3>
          <Badge variant="neutral" size="sm">
            {t("networkSecurity.conduit.ipv6AllowBadge")}
          </Badge>
          {isAllPorts ? (
            <Tooltip content={t("networkSecurity.conduit.allPortsTooltip")}>
              <Badge variant="warn" size="sm" dot>
                <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkSecurity.conduit.allPortsBadge")}</span>
              </Badge>
            </Tooltip>
          ) : null}
          {!config.enable ? (
            <Badge variant="neutral" size="sm">
              {t("networkSecurity.common.disabled")}
            </Badge>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <RuleEnableSwitch
            checked={config.enable}
            disabled={busy}
            ariaLabel={`${t("networkSecurity.common.toggleEnable")} · ${displayName}`}
            onToggle={() => onToggleEnable(entry)}
          />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => onEdit(entry)}
          >
            <Pencil className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
            <span className="hidden sm:inline">{t("networkSecurity.common.edit")}</span>
          </Button>
          <ConfirmDialog
            title={t("networkSecurity.confirmDelete.nat6Title")}
            description={t("networkSecurity.confirmDelete.nat6Desc", { name: displayName })}
            confirmLabel={t("networkSecurity.confirmDelete.confirm")}
            onConfirm={() => onDelete(entry)}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                aria-label={`${t("networkSecurity.common.delete")} · ${displayName}`}
              >
                <Trash2 className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
              </Button>
            }
          />
        </div>
      </div>

      {/* Cross-Section Inbound Allow Conduit (Strictly No Port Translation Grammar) */}
      <div className="grid grid-cols-1 items-center gap-3 px-3.5 py-3 sm:px-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.95fr)_minmax(0,1.25fr)]">
        {/* Left: WAN Entry + Allowed Ports / All-Ports Warning */}
        <div className="min-w-0 space-y-1.5">
          <div className="text-[0.6875rem] font-medium text-hint">
            {t("networkSecurity.conduit.wanEntry")}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <WanEntryPill wanLinkId={wanLinkId} context={context} />
          </div>

          {isAllPorts ? (
            <div className="inline-flex items-center gap-1.5 rounded-control border border-warn/35 bg-warn-soft px-2 py-1 text-xs font-medium text-warn">
              <AlertTriangle className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkSecurity.conduit.allPortsBadge")}</span>
              <span className="font-mono text-[0.6875rem] opacity-85">1-65535</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {visiblePorts.length === 0 ? (
                <span className="text-xs text-hint">{t("networkSecurity.conduit.noPorts")}</span>
              ) : (
                visiblePorts.map((port) => (
                  <span
                    key={port}
                    className="inline-flex items-center rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-ink tabular-nums"
                  >
                    {port}
                  </span>
                ))
              )}
              {hiddenPortCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAllPortsList(true)}
                  className="inline-flex cursor-pointer items-center rounded-badge border border-hairline bg-surface px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted hover:border-accent/40 hover:text-ink"
                >
                  {t("networkSecurity.conduit.morePorts", { count: hiddenPortCount })}
                </button>
              ) : null}
            </div>
          )}
        </div>

        {/* Center: Protocol + Direct Inbound Allow Arrow */}
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="hidden h-px flex-1 bg-hairline md:block" />
            <ProtocolConduitPill l4Protocols={config.l4_protocols} />
            <span aria-hidden="true" className="hidden h-px flex-1 bg-hairline md:block" />
            <ArrowRight className="size-3.5 shrink-0 text-upload" strokeWidth={1.8} aria-hidden="true" />
          </div>
          <div className="text-[0.6875rem] text-hint md:text-center">
            {t("networkSecurity.conduit.allowInbound")}
          </div>
        </div>

        {/* Right: Internal IPv6 Target(s) */}
        <div className="min-w-0 space-y-1.5 md:text-right">
          <div className="text-[0.6875rem] font-medium text-hint">
            {t("networkSecurity.conduit.v6Target")}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
            {resolvedTargets.map((item) => (
              <TargetChip
                key={item.key}
                target={item}
                selectedTargetKey={selectedTargetKey}
                onSelectTarget={onSelectTarget}
              />
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}

export function BlacklistShieldCard({
  entry,
  busy,
  onToggleEnable,
  onEdit,
  onDelete,
}: {
  entry: SecurityBlacklistEntry;
  busy: boolean;
  onToggleEnable: (entry: SecurityBlacklistEntry) => void;
  onEdit: (entry: SecurityBlacklistEntry) => void;
  onDelete: (entry: SecurityBlacklistEntry) => void;
}) {
  const { t } = useTranslation();
  const { config, networks, geo } = entry;
  const displayName = config.remark.trim() || config.name?.trim() || t("networkSecurity.common.untitledRule");

  return (
    <article
      data-slot="firewall-blacklist-card"
      data-enabled={config.enable ? "true" : "false"}
      className={cn(
        "rounded-card border border-hairline bg-surface transition-colors hover:border-muted/35",
        !config.enable && "opacity-70",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/80 px-3.5 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <StatusDot
            tone={config.enable ? "healthy" : "hint"}
            size="md"
            label={t(config.enable ? "networkSecurity.common.enabled" : "networkSecurity.common.disabled")}
          />
          <ShieldBan
            className={cn("size-3.5 shrink-0", config.enable ? "text-dns-block" : "text-hint")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h3 className="min-w-0 truncate text-[0.8125rem] font-semibold text-ink">
            {displayName}
          </h3>
          <span className="text-xs text-hint tabular-nums">
            {t("networkSecurity.conduit.shieldSummary", {
              cidr: networks.length,
              geo: geo.length,
            })}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <RuleEnableSwitch
            checked={config.enable}
            disabled={busy}
            ariaLabel={`${t("networkSecurity.common.toggleEnable")} · ${displayName}`}
            onToggle={() => onToggleEnable(entry)}
          />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => onEdit(entry)}
          >
            <Pencil className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
            <span className="hidden sm:inline">{t("networkSecurity.common.edit")}</span>
          </Button>
          <ConfirmDialog
            title={t("networkSecurity.confirmDelete.blacklistTitle")}
            description={t("networkSecurity.confirmDelete.blacklistDesc", { name: displayName })}
            confirmLabel={t("networkSecurity.confirmDelete.confirm")}
            onConfirm={() => onDelete(entry)}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                aria-label={`${t("networkSecurity.common.delete")} · ${displayName}`}
              >
                <Trash2 className="size-3.5" strokeWidth={1.65} aria-hidden="true" />
              </Button>
            }
          />
        </div>
      </div>

      <div className="px-3.5 py-3 sm:px-4">
        {networks.length === 0 && geo.length === 0 ? (
          <p className="text-xs text-hint">{t("networkSecurity.conduit.emptySources")}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {networks.map((cidr) => (
              <span
                key={`cidr:${cidr}`}
                className="inline-flex items-center rounded-badge border border-hairline bg-surface-subtle px-2 py-0.5 font-mono text-xs text-ink tabular-nums"
              >
                {cidr}
              </span>
            ))}
            {geo.map((item) => {
              const geoCode = item.attribute_key
                ? `${item.name}:${item.key}@${item.attribute_key}`
                : `${item.name}:${item.key}`;
              return (
                <span
                  key={`geo:${geoCode}:${item.inverse ? "inv" : "std"}`}
                  className="inline-flex items-center gap-1 rounded-badge border border-dns-block/25 bg-dns-block/10 px-2 py-0.5 font-mono text-xs font-medium text-dns-block"
                >
                  {item.inverse ? (
                    <span className="text-[0.6875rem] uppercase">
                      {t("networkSecurity.conduit.inversePrefix")}
                    </span>
                  ) : null}
                  <span>{geoCode}</span>
                </span>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
}
