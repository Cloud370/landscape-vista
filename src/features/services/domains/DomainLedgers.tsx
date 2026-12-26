import { ledgerText } from "@/components/ui/table";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Ellipsis, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame, ledgerGridHeader, ledgerGridRow } from "@/components/ui/ledger-frame";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  aggregateFamily, certificateDays, compareExpiry, matchingWildcard, type Certificate,
  type DomainBundle, type FamilyReading, type coverageRows,
} from "./workbench-model";

export type EditorKind = "ddns" | "certificates" | "providers" | "accounts";
export type DomainAction = "sync" | "cancelSync" | "toggle" | "issue" | "renew" | "cancelOrder" | "revoke"
  | "register" | "verify" | "deactivate" | "deleteDdns" | "deleteCertificate" | "deleteProvider" | "deleteAccount";

interface LedgerActions {
  edit: (kind: EditorKind, id: string, validate?: boolean) => void;
  run: (action: DomainAction, id: string, name: string, enabled?: boolean) => void;
  busy: ReadonlySet<string>;
}

const coverageColumns = "grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] @min-[44rem]:grid-cols-[minmax(0,1.5fr)_6rem_minmax(0,1fr)_8.5rem_3.5rem]";
const ddnsColumns = [
  "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]",
  "@min-[38rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)_7rem]",
  "@min-[66rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_7rem]",
].join(" ");
const ddnsIpv4 = "col-start-1 row-start-2 min-w-0 @min-[38rem]:col-start-3 @min-[38rem]:row-start-1";
const ddnsIpv6 = "col-start-2 row-start-2 min-w-0 @min-[38rem]:col-start-4 @min-[38rem]:row-start-1";
const certColumns = "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @min-[38rem]:grid-cols-[2fr_0.65fr_0.8fr_0.7fr_1fr_5rem]";
const settingsColumns = "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @min-[38rem]:grid-cols-[1.7fr_1fr_1fr_1fr_6.5rem]";
const providerColumns = "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @min-[38rem]:grid-cols-[1.7fr_1fr_1fr_6.5rem]";
const grid = "grid w-full min-w-0 items-center gap-x-3 px-4 sm:px-5";
const row = cn(ledgerGridRow, "gap-y-1 py-1.5 text-xs @min-[44rem]:py-0");
const wider = "hidden @min-[66rem]:block";
const desktop = "hidden @min-[38rem]:block";

function Heading({ columns, cells }: { columns: string; cells: readonly (ReactNode | [ReactNode, string])[] }) {
  return (
    <div data-ledger-header="" className={cn(grid, ledgerGridHeader, columns, "hidden @min-[38rem]:grid")}>
      {cells.map((cell, index) => Array.isArray(cell)
        ? <span key={index} data-ledger-actions={cell[1] === "text-right" ? "" : undefined} className={cell[1]}>{cell[0]}</span>
        : <span key={index} className="min-w-0">{cell}</span>)}
    </div>
  );
}

function TextCell({ title, subtitle, muted = false }: { title: string; subtitle?: string; muted?: boolean }) {
  return (
    <span className="block min-w-0">
      <span className={cn("block truncate", ledgerText.name, muted && "text-muted")}>{title}</span>
      {subtitle && <span className={cn("block truncate", ledgerText.detail)}>{subtitle}</span>}
    </span>
  );
}

function familyState(reading: Pick<NonNullable<FamilyReading>, "status" | "reason"> | null, paused = false, configured = true) {
  return paused ? "disabled" : !configured || reading?.reason === "not_configured" ? "unconfigured" : reading?.status ?? "unknown";
}

function familyTone(state: ReturnType<typeof familyState>) {
  return state === "error" ? "danger" : state === "syncing" ? "warn" : state === "success" ? "healthy" : "hint";
}

function FamilyCell({ reading, family, paused, configured = true }: {
  reading: Pick<NonNullable<FamilyReading>, "status" | "reason" | "ips"> | null;
  family: "IPv4" | "IPv6";
  paused?: boolean;
  configured?: boolean;
}) {
  const { t } = useTranslation();
  const state = familyState(reading, paused, configured);
  return (
    <span className="block min-w-0 text-xs">
      <span className="flex min-w-0 items-center gap-1.5">
        <StatusDot size="sm" tone={familyTone(state)} />
        <span className={cn("truncate", state === "error" ? "text-danger" : "text-muted")}>
          <span className="@min-[38rem]:sr-only">{family} · </span>{t(`domains.value.${state}`)}
        </span>
      </span>
      {reading?.ips.length ? (
        <span className="block truncate pl-3 font-mono text-[11px]">{reading.ips[0]}{reading.ips.length > 1 && ` +${reading.ips.length - 1}`}</span>
      ) : null}
    </span>
  );
}

export function ExpiryValue({ days }: { days: number | null }) {
  const { t } = useTranslation();
  return (
    <span className={cn("whitespace-nowrap font-mono text-xs tabular-nums", days == null ? "text-muted" : days <= 0 ? "text-danger" : days <= 30 ? "text-warn" : "text-ink")}>
      {days == null ? t("domains.value.unknown") : days <= 0 ? t("domains.bucket.expired") : t("domains.days", { count: Math.ceil(days) })}
    </span>
  );
}

export function CoverageLedger({ rows, onInspect }: {
  rows: ReturnType<typeof coverageRows>;
  onInspect: (domain: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <LedgerFrame label={t("domains.views.coverage")} headerClassName={cn(grid, coverageColumns, "hidden @min-[44rem]:grid")}
      header={<>
        <span>{t("domains.columns.identity")}</span>
        <span>{t("domains.columns.resolution")}</span>
        <span>{t("domains.columns.addresses")}</span>
        <span>
          <GuideHoverCard topic="certExpiryRuler" facts={[]}>
            {t("domains.columns.expiry")}
          </GuideHoverCard>
        </span>
        <span data-ledger-actions="">{t("domains.actions")}</span>
      </>}>
      {rows.map(({ domain, ddns, certificate, days, ipv4, ipv6, rules, attention }) => {
        const via = certificate && matchingWildcard(certificate, domain);
        const paused = ddns.length > 0 && ddns.every((record) => !record.enabled || !record.job.enabled);
        const families = [["IPv4", ipv4], ["IPv6", ipv6]] as const;
        const sources = [ddns.length && t("domains.views.ddns"), certificate && t("domains.certificate"),
          rules?.length && t("domains.webGateway")].filter(Boolean).join(" · ");
        return (
          <button key={domain} type="button" data-ledger-row="" aria-label={domain} aria-haspopup="dialog" onClick={() => onInspect(domain)}
            className={cn(grid, ledgerGridRow, coverageColumns, "gap-y-0.5 py-1 text-[13px] @min-[44rem]:py-0", "cursor-pointer text-left outline-accent hover:bg-surface-subtle/50 focus-visible:-outline-offset-2 focus-visible:outline-2")}>
            <span className="col-span-2 min-w-0 @min-[44rem]:col-span-1"><TextCell title={domain} subtitle={sources} /></span>
            <span className="col-start-1 row-start-2 min-w-0 @min-[44rem]:col-start-2 @min-[44rem]:row-start-1">
              {families.map(([family, reading]) => {
                const state = familyState(reading, paused, ddns.length > 0);
                return <span key={family} className="flex min-w-0 items-center gap-1 text-xs text-muted"
                  aria-label={`${family} · ${t(`domains.value.${state}`)}`}>
                  <StatusDot size="sm" tone={familyTone(state)} />
                  <span className="truncate">{t(`domains.value.${state}`)}</span>
                </span>;
              })}
            </span>
            <span className="col-start-2 row-start-2 min-w-0 @min-[44rem]:col-start-3 @min-[44rem]:row-start-1">
              {families.map(([family, { ips }]) => (
                <span key={family} className="flex min-w-0 items-center gap-1.5 text-xs">
                  <span className="shrink-0 text-muted">{family}</span>
                  <span className="truncate font-mono">{ips[0] ?? t("domains.value.unknown")}{ips.length > 1 && ` +${ips.length - 1}`}</span>
                </span>
              ))}
            </span>
            <span className="col-start-3 row-start-2 min-w-0 text-right @min-[44rem]:col-start-4 @min-[44rem]:row-start-1 @min-[44rem]:text-left">
              {certificate ? <><ExpiryValue days={days} /><span className="hidden truncate text-xs text-muted @min-[44rem]:block">{via ? t("domains.via", { name: via }) : certificate.name}</span></>
                : <span className="text-xs text-muted">{t("domains.value.unconfigured")}</span>}
            </span>
            <span data-ledger-actions="" className="col-start-3 row-start-1 inline-flex items-center gap-1 @min-[44rem]:col-start-5">
              {attention.length > 0 && <StatusDot size="sm" tone="warn" />}
              <ChevronRight aria-hidden="true" className="size-4 text-muted" />
            </span>
          </button>
        );
      })}
    </LedgerFrame>
  );
}

function date(value: number | null, language: string) {
  return value == null ? null : new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" }).format(value * 1000);
}

export function DdnsLedger({ jobs, providers, actions }: {
  jobs: DomainBundle["ddns"]; providers: DomainBundle["providers"]; actions: LedgerActions;
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  return (
    <LedgerFrame label={t("domains.views.ddns")}>
      <Heading columns={ddnsColumns} cells={[
        t("domains.fields.jobZone"),
        <GuideHoverCard key="provider" topic="dnsProviders" facts={[{ label: t("domains.views.providers"), value: String(providers.length) }]}>
          {t("domains.fields.provider")}
        </GuideHoverCard>,
        "IPv4", "IPv6",
        [t("domains.fields.updateRetry"), wider], t("domains.fields.state"), [t("domains.actions"), "text-right"],
      ]} />
      <div className="divide-y divide-hairline">
      {jobs.map((job) => {
        const { id, name } = job;
        const key = id ?? name;
        const open = expanded.has(key);
        const running = !!job.phase || job.status === "syncing";
        const busy = id ? actions.busy.has(id) : false;
        const action = running ? "cancelSync" : "sync";
        const state = job.enabled ? (job.phase ?? job.status ?? "unknown") : "disabled";
        return (
          <div key={key}>
            <div data-ledger-row="" className={cn(grid, row, ddnsColumns)}>
              <button type="button" aria-expanded={open} onClick={() => {
                const next = new Set(expanded);
                if (open) next.delete(key);
                else next.add(key);
                setExpanded(next);
              }} className="col-span-2 flex min-w-0 cursor-pointer items-center gap-1.5 rounded-control text-left outline-accent hover:text-accent focus-visible:outline-2 @min-[38rem]:col-span-1">
                {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
                <TextCell title={name} subtitle={job.zone} muted={!job.enabled} />
              </button>
              <span className={desktop}><TextCell title={providers.find(({ id }) => id === job.providerId)?.name ?? t("domains.value.unavailable")} /></span>
              <span className={ddnsIpv4}><FamilyCell family="IPv4" reading={aggregateFamily(job.records, "ipv4")} paused={!job.enabled} /></span>
              <span className={ddnsIpv6}><FamilyCell family="IPv6" reading={aggregateFamily(job.records, "ipv6")} paused={!job.enabled} /></span>
              <span className={wider}>
                <TextCell title={date(job.lastUpdateAt, i18n.language) ?? t("domains.value.unknown")}
                  subtitle={job.nextRetryAt ? t("domains.retryAt", { time: date(job.nextRetryAt, i18n.language) }) : undefined} />
              </span>
              <div className="col-span-2 col-start-1 row-start-3 flex items-center gap-1.5 @min-[38rem]:col-span-1 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
                <Switch size="sm" checked={job.enabled} disabled={!id || busy || running}
                  aria-label={t("domains.toggleJob", { name })}
                  onCheckedChange={(enabled) => id && actions.run("toggle", id, name, enabled)} />
                <span className="truncate text-xs text-muted">{t(`domains.value.${state}`)}</span>
              </div>
              {id && <div data-ledger-actions="" className="col-start-3 row-start-1 flex items-center justify-end gap-0.5 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
                <Button type="button" size="xs" variant="ghost" disabled={busy || (!job.enabled && !running)} onClick={() => actions.run(action, id, name)}>
                  {t(`domains.action.${action}`)}
                </Button>
                <RowActionMenu label={t("domains.rowActions", { name })} disabled={busy} items={[
                  { id: "edit", label: t("domains.action.edit"), onSelect: () => actions.edit("ddns", id) },
                  { id: "delete", label: t("domains.action.delete"), tone: "danger", onSelect: () => actions.run("deleteDdns", id, name) },
                ]} />
              </div>}
            </div>
            {open && <div className="bg-surface-subtle/45">
              {job.records.map((record) => (
                <div key={record.domain} className={cn(grid, ddnsColumns, "min-h-10 grid-cols-2 gap-y-1 border-b border-hairline py-1")}>
                  <span className="col-span-2 min-w-0 pl-3 @min-[38rem]:col-span-1"><TextCell title={record.domain} muted={!job.enabled || !record.enabled} /></span>
                  <span className={ddnsIpv4}><FamilyCell family="IPv4" reading={record.ipv4} paused={!job.enabled || !record.enabled} /></span>
                  <span className={ddnsIpv6}><FamilyCell family="IPv6" reading={record.ipv6} paused={!job.enabled || !record.enabled} /></span>
                </div>
              ))}
              {(job.lastUpdateAt || job.nextRetryAt) && <div className="border-b border-hairline px-5 py-1 text-xs text-muted @min-[66rem]:hidden">
                {job.lastUpdateAt && t("domains.updatedAt", { time: date(job.lastUpdateAt, i18n.language) })}
                {job.lastUpdateAt && job.nextRetryAt ? " · " : null}
                {job.nextRetryAt && t("domains.retryAt", { time: date(job.nextRetryAt, i18n.language) })}
              </div>}
            </div>}
          </div>
        );
      })}
      </div>
    </LedgerFrame>
  );
}

export function CertificateLedger({ certificates, now, actions, onInfo }: {
  certificates: readonly Certificate[]; now: number; actions: LedgerActions; onInfo: (value: Certificate) => void;
}) {
  const { t } = useTranslation();
  const [descending, setDescending] = useState(false);
  const SortIcon = descending ? ArrowDown : ArrowUp;
  const sort = (
    <button type="button" aria-pressed={descending} className="inline-flex cursor-pointer items-center gap-1 rounded-control outline-accent focus-visible:outline-2"
      onClick={() => setDescending(!descending)}>
      {t("domains.fields.expires")}<SortIcon className="size-3" aria-hidden="true" />
    </button>
  );
  return (
    <LedgerFrame label={t("domains.views.certificates")}>
      <div className="flex justify-end border-b border-hairline px-2 py-1 text-xs text-muted @min-[38rem]:hidden">{sort}</div>
      <Heading columns={certColumns} cells={[t("domains.fields.nameSans"), t("domains.fields.type"), t("domains.fields.assignment"), sort, t("domains.fields.orderState"), [t("domains.actions"), "text-right"]]} />
      {[...certificates].sort((a, b) => compareExpiry(a, b, now, descending)).map((cert) => {
        const { id, name } = cert;
        const active = !!cert.phase || cert.status === "processing";
        const days = certificateDays(cert, now);
        const status = cert.status === "valid" && days !== null && days <= 0 ? "expired" : cert.status;
        const acmeReady = cert.type === "acme" && cert.provider && cert.account?.status === "registered";
        const canIssue = acmeReady && (["pending", "invalid", "expired", "revoked", "cancelled"] as const).some((state) => state === status);
        const canRenew = acmeReady && (status === "valid" || status === "expired");
        const assignment = [cert.forGateway && t("domains.webGateway"), cert.forApi && t("domains.api")].filter(Boolean).join(" · ");
        return (
          <div key={id ?? name} data-ledger-row="" className={cn(grid, row, certColumns, "py-0.5")}>
            <div className="col-span-2 min-w-0 @min-[38rem]:col-span-1">
              <TextCell title={name} />
              <ChipOverflow maxVisible={2} items={cert.domains.map((domain) => ({
                key: domain, content: <span className="block max-w-40 truncate font-mono text-[11px] text-muted">{domain}</span>,
              }))} />
            </div>
            <span className="col-start-1 row-start-2 truncate text-xs text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">{t(`domains.certType.${cert.type}`)}</span>
            <span className={cn("col-start-2 row-start-3 truncate text-xs text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto")}>{assignment || t("domains.value.unassigned")}</span>
            <span className="col-start-2 row-start-2 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto"><ExpiryValue days={days} /></span>
            <span className="col-start-1 row-start-3 truncate text-xs text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
              {t(`domains.value.${cert.phase ?? status}`)}
            </span>
            <div data-ledger-actions="" className="col-start-3 row-start-1 flex items-center justify-end gap-0.5 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
              <Button type="button" variant="ghost" size="xs" onClick={() => onInfo(cert)}>{t("domains.action.info")}</Button>
              {id && <RowActionMenu icon={Ellipsis} label={t("domains.rowActions", { name })} disabled={actions.busy.has(id)} items={[
                ...(active ? [{ id: "cancel", label: t("domains.action.cancelOrder"), onSelect: () => actions.run("cancelOrder", id, name) }] : [
                  ...(canIssue ? [{ id: "issue", label: t("domains.action.issue"), onSelect: () => actions.run("issue", id, name) }] : []),
                  ...(canRenew ? [{ id: "renew", label: t("domains.action.renew"), onSelect: () => actions.run("renew", id, name) }] : []),
                  ...(cert.type === "acme" && status === "valid" ? [{ id: "revoke", label: t("domains.action.revoke"), tone: "danger" as const, onSelect: () => actions.run("revoke", id, name) }] : []),
                ]),
                { id: "edit", label: t("domains.action.edit"), onSelect: () => actions.edit("certificates", id) },
                { id: "delete", label: t("domains.action.delete"), tone: "danger", onSelect: () => actions.run("deleteCertificate", id, name) },
              ]} />}
            </div>
          </div>
        );
      })}
    </LedgerFrame>
  );
}

export function ProviderLedger({ providers, actions }: { providers: DomainBundle["providers"]; actions: LedgerActions }) {
  const { t } = useTranslation();
  return (
    <LedgerFrame label={t("domains.views.providers")}>
      <Heading columns={providerColumns} cells={[
        t("domains.fields.name"),
        <GuideHoverCard key="type" topic="dnsProviders" facts={[{ label: t("domains.views.providers"), value: String(providers.length) }]}>
          {t("domains.fields.type")}
        </GuideHoverCard>,
        t("domains.fields.ttl"), [t("domains.actions"), "text-right"],
      ]} />
      {providers.map(({ id, name, type, ttl }) => (
        <div key={id ?? name} data-ledger-row="" className={cn(grid, row, providerColumns)}>
          <TextCell title={name} />
          <span className="truncate text-xs text-muted">{t(`domains.providerType.${type}`, { defaultValue: t("domains.value.unknown") })}</span>
          <span className="col-span-2 text-xs text-muted @min-[38rem]:col-span-1">{ttl == null ? t("domains.value.default") : t("domains.seconds", { count: ttl })}</span>
          {id && <div data-ledger-actions="" className="col-start-3 row-start-1 flex items-center justify-end @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
            <Button type="button" variant="ghost" size="xs" onClick={() => actions.edit("providers", id, true)}>{t("domains.action.validate")}</Button>
            <RowActionMenu label={t("domains.rowActions", { name })} disabled={actions.busy.has(id)} items={[
              { id: "edit", label: t("domains.action.edit"), onSelect: () => actions.edit("providers", id) },
              { id: "delete", label: t("domains.action.delete"), tone: "danger", onSelect: () => actions.run("deleteProvider", id, name) },
            ]} />
          </div>}
        </div>
      ))}
    </LedgerFrame>
  );
}

export function AccountLedger({ accounts, actions }: { accounts: DomainBundle["accounts"]; actions: LedgerActions }) {
  const { t } = useTranslation();
  return (
    <LedgerFrame label={t("domains.views.accounts")}>
      <Heading columns={settingsColumns} cells={[
        t("domains.fields.name"), t("domains.fields.type"),
        <GuideHoverCard key="env" topic="acmeAccounts" facts={[{ label: t("domains.views.accounts"), value: String(accounts.length) }]}>
          {t("domains.fields.environment")}
        </GuideHoverCard>,
        t("domains.fields.state"), [t("domains.actions"), "text-right"],
      ]} />
      {accounts.map(({ id, name, email, type, staging, status }) => {
        const pending = status === "registering" || status === "deactivating";
        const registered = status === "registered";
        const busy = id ? actions.busy.has(id) : false;
        const mainAction = registered ? "verify" : "register";
        return (
          <div key={id ?? name} data-ledger-row="" className={cn(grid, row, settingsColumns)}>
            <TextCell title={name} subtitle={email} />
            <span className="truncate text-xs text-muted">{t(`domains.accountType.${type}`)}</span>
            <span className="col-start-1 row-start-2 text-xs text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">{t(staging ? "domains.staging" : "domains.production")}</span>
            <span className="col-start-2 row-start-2 text-xs text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">{t(`domains.value.${status}`)}</span>
            {id && <div data-ledger-actions="" className="col-start-3 row-start-1 flex items-center justify-end @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
              <Button type="button" variant="ghost" size="xs" disabled={busy || pending} onClick={() => actions.run(mainAction, id, name)}>{t(`domains.action.${mainAction}`)}</Button>
              <RowActionMenu label={t("domains.rowActions", { name })} disabled={busy || pending} items={[
                { id: "edit", label: t("domains.action.edit"), onSelect: () => actions.edit("accounts", id) },
                ...(registered ? [{ id: "deactivate", label: t("domains.action.deactivate"), tone: "danger" as const, onSelect: () => actions.run("deactivate", id, name) }] : []),
                { id: "delete", label: t("domains.action.delete"), tone: "danger", onSelect: () => actions.run("deleteAccount", id, name) },
              ]} />
            </div>}
          </div>
        );
      })}
    </LedgerFrame>
  );
}

export function LedgerCreate({ view, disabled, onCreate }: { view: EditorKind | "coverage"; disabled: boolean; onCreate: (kind: EditorKind) => void }) {
  const { t } = useTranslation();
  const add = t("domains.new");
  if (view === "coverage") {
    return <RowActionMenu primary caption={add} label={add} icon={Plus} disabled={disabled} items={
      (["ddns", "certificates", "providers", "accounts"] as const).map((kind) => ({
        id: kind, label: t(`domains.create.${kind}`), onSelect: () => onCreate(kind),
      }))
    } />;
  }
  return <Tooltip content={t(`domains.create.${view}`)}><Button type="button" size="sm" variant="primary" disabled={disabled} aria-label={t(`domains.create.${view}`)} onClick={() => onCreate(view)}>
    <Plus className="size-3.5" aria-hidden="true" />
    {t(`domains.create.${view}`)}
  </Button></Tooltip>;
}
