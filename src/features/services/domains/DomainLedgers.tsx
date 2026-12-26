import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Ellipsis } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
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

const coverageColumns = "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @min-[38rem]:grid-cols-[1.4fr_1fr_1fr_1.1fr_1fr_1rem] @min-[66rem]:grid-cols-[1.4fr_1fr_1fr_1.1fr_1fr_1fr_1rem]";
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
const grid = "grid w-full min-w-0 items-center gap-x-3 px-2 @min-[38rem]:gap-x-2 @min-[66rem]:gap-x-4";
const row = "min-h-14 gap-y-1 border-b border-hairline py-1.5 text-sm @min-[38rem]:min-h-13 @min-[38rem]:[&>*]:min-w-0";
const wider = "hidden @min-[66rem]:block";
const desktop = "hidden @min-[38rem]:block";

function Heading({ columns, cells }: { columns: string; cells: readonly (ReactNode | [ReactNode, string])[] }) {
  return (
    <div className={cn(grid, columns, "hidden min-h-8 border-b border-hairline text-xs font-medium text-muted @min-[38rem]:grid")}>
      {cells.map((cell, index) => Array.isArray(cell)
        ? <span key={index} className={cell[1]}>{cell[0]}</span>
        : <span key={index} className="min-w-0">{cell}</span>)}
    </div>
  );
}

function TextCell({ title, subtitle, mono = false }: { title: string; subtitle?: string; mono?: boolean }) {
  return (
    <span className="block min-w-0">
      <span className={cn("block truncate font-medium", mono && "font-mono text-xs")}>{title}</span>
      {subtitle && <span className="block truncate text-xs text-muted">{subtitle}</span>}
    </span>
  );
}

function FamilyCell({ reading, family, paused, configured = true }: {
  reading: Pick<NonNullable<FamilyReading>, "status" | "reason" | "ips"> | null;
  family: "IPv4" | "IPv6";
  paused?: boolean;
  configured?: boolean;
}) {
  const { t } = useTranslation();
  const state = paused ? "disabled" : !configured || reading?.reason === "not_configured" ? "unconfigured" : reading?.status ?? "unknown";
  return (
    <span className="block min-w-0 text-xs">
      <span className="flex min-w-0 items-center gap-1.5">
        <StatusDot size="sm" tone={state === "error" ? "danger" : state === "syncing" ? "warn" : state === "success" ? "healthy" : "hint"} />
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
    <>
      <Heading columns={coverageColumns} cells={[
        t("domains.fields.domain"), "IPv4", "IPv6", t("domains.certificate"),
        [<GuideHoverCard key="guide" topic="domainCoverageChain" facts={[]}>{t("domains.webGateway")}</GuideHoverCard>, wider],
        t("domains.attention"), null,
      ]} />
      {rows.map(({ domain, ddns, certificate, days, ipv4, ipv6, rules, attention }) => {
        const via = certificate && matchingWildcard(certificate, domain);
        const enabledRules = rules?.filter((rule) => rule.enabled) ?? [];
        return (
          <button key={domain} type="button" onClick={() => onInspect(domain)}
            className={cn(grid, row, coverageColumns, "cursor-pointer text-left outline-accent hover:bg-surface-subtle focus-visible:-outline-offset-2 focus-visible:outline-2")}>
            <span className="col-span-2 min-w-0 @min-[38rem]:col-span-1"><TextCell title={domain} mono /></span>
            <span className="col-start-1 row-start-2 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto"><FamilyCell reading={ipv4} family="IPv4" configured={ddns.length > 0} paused={ddns.length > 0 && ddns.every((record) => !record.enabled || !record.job.enabled)} /></span>
            <span className="col-start-2 row-start-2 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto"><FamilyCell reading={ipv6} family="IPv6" configured={ddns.length > 0} paused={ddns.length > 0 && ddns.every((record) => !record.enabled || !record.job.enabled)} /></span>
            <span className="col-start-1 row-start-3 min-w-0 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
              {certificate ? <><ExpiryValue days={days} /><span className="block truncate text-xs text-muted">{via ? t("domains.via", { name: via }) : certificate.name}</span></>
                : <span className="text-xs text-muted">{t("domains.value.unconfigured")}</span>}
            </span>
            <span className={wider}>
              <TextCell title={enabledRules[0]?.name ?? (rules === null ? t("domains.value.unavailable") : rules.length ? t("domains.value.disabled") : t("domains.value.unconfigured"))}
                subtitle={enabledRules.length > 1 ? t("domains.more", { count: enabledRules.length - 1 }) : undefined} />
            </span>
            <span className="col-span-2 col-start-2 row-start-3 min-w-0 space-y-0.5 @min-[38rem]:col-span-1 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
              {attention.slice(0, 2).map((item, index) => (
                <span key={item} className="block truncate text-xs font-medium text-warn">
                  {t(`domains.finding.${item}`)}{index === 1 && attention.length > 2 ? " +1" : null}
                </span>
              ))}
            </span>
            <ChevronRight aria-hidden="true" className="col-start-3 row-start-1 size-4 text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto" />
          </button>
        );
      })}
    </>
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
    <>
      <Heading columns={ddnsColumns} cells={[
        t("domains.fields.jobZone"), t("domains.fields.provider"), "IPv4", "IPv6",
        [t("domains.fields.updateRetry"), wider], t("domains.fields.state"), [t("domains.actions"), "text-right"],
      ]} />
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
            <div className={cn(grid, row, ddnsColumns)}>
              <button type="button" aria-expanded={open} onClick={() => {
                const next = new Set(expanded);
                if (open) next.delete(key);
                else next.add(key);
                setExpanded(next);
              }} className="col-span-2 flex min-w-0 cursor-pointer items-center gap-1.5 rounded-control text-left outline-accent hover:text-accent focus-visible:outline-2 @min-[38rem]:col-span-1">
                {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
                <TextCell title={name} subtitle={job.zone} />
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
              {id && <div className="col-start-3 row-start-1 flex items-center justify-end gap-0.5 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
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
                  <span className="col-span-2 min-w-0 pl-3 @min-[38rem]:col-span-1"><TextCell title={record.domain} mono /></span>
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
    </>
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
    <>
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
          <div key={id ?? name} className={cn(grid, row, certColumns, "py-0.5")}>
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
            <div className="col-start-3 row-start-1 flex items-center justify-end gap-0.5 @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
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
    </>
  );
}

export function ProviderLedger({ providers, actions }: { providers: DomainBundle["providers"]; actions: LedgerActions }) {
  const { t } = useTranslation();
  return (
    <>
      <Heading columns={providerColumns} cells={[t("domains.fields.name"), t("domains.fields.type"), t("domains.fields.ttl"), [t("domains.actions"), "text-right"]]} />
      {providers.map(({ id, name, type, ttl }) => (
        <div key={id ?? name} className={cn(grid, row, providerColumns)}>
          <TextCell title={name} />
          <span className="truncate text-xs text-muted">{t(`domains.providerType.${type}`, { defaultValue: t("domains.value.unknown") })}</span>
          <span className="col-span-2 text-xs text-muted @min-[38rem]:col-span-1">{ttl == null ? t("domains.value.default") : t("domains.seconds", { count: ttl })}</span>
          {id && <div className="col-start-3 row-start-1 flex items-center justify-end @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
            <Button type="button" variant="ghost" size="xs" onClick={() => actions.edit("providers", id, true)}>{t("domains.action.validate")}</Button>
            <RowActionMenu label={t("domains.rowActions", { name })} disabled={actions.busy.has(id)} items={[
              { id: "edit", label: t("domains.action.edit"), onSelect: () => actions.edit("providers", id) },
              { id: "delete", label: t("domains.action.delete"), tone: "danger", onSelect: () => actions.run("deleteProvider", id, name) },
            ]} />
          </div>}
        </div>
      ))}
    </>
  );
}

export function AccountLedger({ accounts, actions }: { accounts: DomainBundle["accounts"]; actions: LedgerActions }) {
  const { t } = useTranslation();
  return (
    <>
      <Heading columns={settingsColumns} cells={[t("domains.fields.name"), t("domains.fields.type"), t("domains.fields.environment"), t("domains.fields.state"), [t("domains.actions"), "text-right"]]} />
      {accounts.map(({ id, name, email, type, staging, status }) => {
        const pending = status === "registering" || status === "deactivating";
        const registered = status === "registered";
        const busy = id ? actions.busy.has(id) : false;
        const mainAction = registered ? "verify" : "register";
        return (
          <div key={id ?? name} className={cn(grid, row, settingsColumns)}>
            <TextCell title={name} subtitle={email} />
            <span className="truncate text-xs text-muted">{t(`domains.accountType.${type}`)}</span>
            <span className="col-start-1 row-start-2 text-xs text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">{t(staging ? "domains.staging" : "domains.production")}</span>
            <span className="col-start-2 row-start-2 text-xs text-muted @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">{t(`domains.value.${status}`)}</span>
            {id && <div className="col-start-3 row-start-1 flex items-center justify-end @min-[38rem]:col-start-auto @min-[38rem]:row-start-auto">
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
    </>
  );
}

export function LedgerCreate({ view, onCreate }: { view: EditorKind | "coverage"; onCreate: (kind: EditorKind) => void }) {
  const { t } = useTranslation();
  const add = t("domains.new");
  if (view === "coverage") {
    return <RowActionMenu label={add} caption={add} icon={ChevronDown} items={
      (["ddns", "certificates", "providers", "accounts"] as const).map((kind) => ({
        id: kind, label: t(`domains.create.${kind}`), onSelect: () => onCreate(kind),
      }))
    } />;
  }
  return <Tooltip content={t(`domains.create.${view}`)}><Button type="button" size="sm" variant="primary" onClick={() => onCreate(view)}>
    <span className="sr-only @min-[43rem]:not-sr-only">{t(`domains.create.${view}`)}</span>
    <span aria-hidden="true" className="@min-[43rem]:hidden">{add}</span>
  </Button></Tooltip>;
}
