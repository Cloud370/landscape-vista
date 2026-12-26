import { useRef, useState } from "react";
import { ArrowRightLeft, Copy, Play, Square, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { containerLedgerRow, ContainerLedger, LedgerCell, LedgerIdentity, LedgerState } from "./ContainerLedger";
import { formatCreatedTimestamp, isDockerContainerRunning, lookupDockerExit, type DockerContainerItem, type DockerExitLookup, type DockerStateBundle } from "./containers-workbench-model";

function dockerState(raw: string | null) {
  const state = raw?.toLowerCase();
  return state && ["running", "exited", "paused", "created", "restarting", "dead"].includes(state) ? state : "unknown";
}

function RoutingExit({ exit, name }: { exit: DockerExitLookup; name: string | null }) {
  const { t } = useTranslation();
  if (exit.registered && name) {
    return (
      <Tooltip content={t("containers.docker.exitBadge.openFlowsTooltip")}>
        <Link to={`/network/flows?${new URLSearchParams({ exit: name })}`} data-slot="netns-flows-link" aria-label={t("containers.docker.exitBadge.openFlowsTooltip")}
          className="inline-flex max-w-full items-center gap-1 font-medium text-accent hover:underline">
          <ArrowRightLeft className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t("containers.docker.exitBadge.registered")}</span>
        </Link>
      </Tooltip>
    );
  }
  return <span className="block truncate text-muted">{t(exit.registered === false ? "containers.docker.exitBadge.unregistered" : "containers.docker.exitBadge.unknown")}</span>;
}

export function DockerBerthsPanel({ rows, dockerState: serviceState, available, filtered, exitMap, busyNames, onStartContainer, onStopContainer, onRemoveContainer }: {
  rows: readonly DockerContainerItem[];
  dockerState: DockerStateBundle["state"];
  available: boolean;
  filtered: boolean;
  exitMap: ReadonlyMap<string, DockerExitLookup>;
  busyNames: Record<string, boolean>;
  onStartContainer: (name: string) => void;
  onStopContainer: (name: string) => void;
  onRemoveContainer: (name: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const [inspection, setInspection] = useState<DockerContainerItem | null>(null);
  const rowTrigger = useRef<HTMLButtonElement | null>(null);
  const [remove, setRemove] = useState<string | null>(null);
  const missing = t("containers.ledger.missing");
  const nameOf = (item: DockerContainerItem) => item.name ?? item.id?.slice(0, 12) ?? t("containers.docker.unnamed");
  const createdOf = (item: DockerContainerItem) => formatCreatedTimestamp(item.createdSeconds, i18n.language) ?? missing;
  const inspected = inspection && (rows.find((row) => inspection.id ? row.id === inspection.id : row === inspection) ?? inspection);
  const registeredCount = rows.filter((item) => lookupDockerExit(exitMap, item.name).registered).length;

  const emptyMessage = !available
    ? t(serviceState === "stopped" || serviceState === "disabled" ? "containers.docker.serviceOfflineTitle" : "containers.ledger.dockerUnavailable")
    : t(filtered ? "containers.docker.emptyFilteredTitle" : "containers.docker.emptyTitle");

  return (
    <>
      {rows.length ? <ContainerLedger kind="docker" label={t("containers.tabs.docker")} columns={[
        t("containers.ledger.identity"), t("containers.ledger.runningStatus"), t("containers.ledger.networkAddress"),
        <GuideHoverCard
          key="exit"
          topic="containerNetnsExits"
          facts={[
            { label: t("containers.docker.exitBadge.registered"), value: `${registeredCount}/${rows.length}` },
          ]}
        >
          {t("containers.ledger.routingExit")}
        </GuideHoverCard>,
        t("containers.ledger.actions"),
      ]}>
        {rows.map((item, index) => {
          const name = item.name;
          const displayName = nameOf(item);
          const state = dockerState(item.state);
          const running = isDockerContainerRunning(item.state);
          const canStop = running || state === "paused" || state === "restarting";
          const busy = !name || busyNames[name];
          const exit = lookupDockerExit(exitMap, name);
          const inspect = (trigger: HTMLButtonElement | null) => {
            rowTrigger.current = trigger;
            setInspection(item);
          };
          const actionLabel = t(canStop ? "containers.docker.actions.stop" : "containers.docker.actions.start");
          const Icon = canStop ? Square : Play;
          return (
            <div key={item.id ?? name ?? index} role="row" data-ledger-row="" data-slot="docker-ledger-row"
              data-registered-exit={exit.registered ?? "unknown"}
              className={`${containerLedgerRow} cursor-pointer`}
              onClick={(event) => {
                if (!(event.target instanceof Element) || event.target.closest("button, a, [role=menu]")) return;
                inspect(event.currentTarget.querySelector<HTMLButtonElement>("[data-action=inspect-docker]"));
              }}>
              <LedgerIdentity name={
                <button type="button" data-action="inspect-docker" aria-label={t("containers.ledger.inspect", { name: displayName })}
                  className="max-w-full cursor-pointer truncate text-left align-bottom outline-accent hover:underline"
                  onClick={(event) => inspect(event.currentTarget)}>{displayName}</button>
              } detail={item.image} />
              <LedgerState label={t(`containers.docker.states.${state}`)} running={running} detail={item.status} />
              <LedgerCell className="truncate font-mono text-xs text-muted">{item.networkMode ?? missing}</LedgerCell>
              <LedgerCell><RoutingExit exit={exit} name={name} /></LedgerCell>
              <LedgerCell actions className="flex items-center">
                <Tooltip content={actionLabel}>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={actionLabel} disabled={busy}
                    onClick={() => { if (name) (canStop ? onStopContainer : onStartContainer)(name); }}>
                    <Icon className="size-3.5" aria-hidden="true" />
                  </Button>
                </Tooltip>
                <RowActionMenu label={t("containers.ledger.rowActions", { name: displayName })} items={[
                  { id: "copy", label: t("containers.ledger.copyId"), icon: Copy, disabled: !item.id, onSelect: () => {
                    if (item.id) void navigator.clipboard.writeText(item.id).then(
                      () => notify(t("containers.ledger.copiedId"), "success"),
                      () => notify(t("containers.ledger.copyFailed"), "error"),
                    );
                  } },
                  { id: "remove", label: t("containers.docker.actions.remove"), icon: Trash2, tone: "danger", disabled: busy, onSelect: () => setRemove(name) },
                ]} />
              </LedgerCell>
            </div>
          );
        })}
      </ContainerLedger> : <LedgerFrame label={t("containers.tabs.docker")} state={{
        kind: !available ? "unavailable" : filtered ? "filteredEmpty" : "unconfigured", message: emptyMessage,
      }} />}
      <ResponsiveDrawer open={Boolean(inspected)} onOpenChange={(open) => { if (!open) setInspection(null); }}
        size="compact" title={inspected ? nameOf(inspected) : ""} subtitle={t("containers.tabs.docker")}
        closeLabel={t("containers.ledger.closeInspector")}
        onCloseAutoFocus={(event) => {
          if (rowTrigger.current?.isConnected) {
            event.preventDefault();
            rowTrigger.current.focus();
          }
        }}>
        {inspected ? (
          <dl className="divide-y divide-hairline text-[13px]">
            <KeyValueRow label={t("containers.ledger.id")} mono>{inspected.id ?? missing}</KeyValueRow>
            <KeyValueRow label={t("containers.docker.fields.image")} mono>{inspected.image ?? missing}</KeyValueRow>
            <KeyValueRow label={t("containers.docker.fields.network")} mono>{inspected.networkMode ?? missing}</KeyValueRow>
            <KeyValueRow label={t("containers.docker.fields.created")} mono>{createdOf(inspected)}</KeyValueRow>
            <KeyValueRow
              label={
                <GuideHoverCard
                  topic="containerNetnsExits"
                  facts={[
                    {
                      label: t("containers.ledger.routingExit"),
                      value: t(
                        lookupDockerExit(exitMap, inspected.name).registered
                          ? "containers.docker.exitBadge.registered"
                          : lookupDockerExit(exitMap, inspected.name).registered === false
                            ? "containers.docker.exitBadge.unregistered"
                            : "containers.docker.exitBadge.unknown",
                      ),
                    },
                  ]}
                >
                  {t("containers.ledger.routingExit")}
                </GuideHoverCard>
              }
              variant="status"
            >
              <RoutingExit exit={lookupDockerExit(exitMap, inspected.name)} name={inspected.name} />
            </KeyValueRow>
          </dl>
        ) : null}
      </ResponsiveDrawer>
      <ConfirmDialog open={Boolean(remove)} onOpenChange={(open) => { if (!open) setRemove(null); }}
        title={t("containers.docker.actions.removeTitle", { name: remove ?? "" })}
        description={t("containers.docker.actions.removeDesc")}
        confirmLabel={t("containers.docker.actions.removeConfirm")}
        onConfirm={() => { if (remove) onRemoveContainer(remove); }} />
    </>
  );
}
