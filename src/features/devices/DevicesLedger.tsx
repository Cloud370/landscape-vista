import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame, ledgerGridRow } from "@/components/ui/ledger-frame";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { cn } from "@/lib/utils";
import type { SortSpec } from "@/lib/domain/collection";
import { DeviceActivityTrailCell, DeviceIdentityCell, DeviceNetworkCell, DeviceRateCell } from "./DeviceCells";
import { DeviceMobileRow } from "./DeviceMobileRow";
import type { DeviceRowView } from "./devices-model";

const columns = [
  { key: "device", label: "devices.columns.device", width: "w-auto", right: false },
  { key: "ipv4", label: "devices.columns.network", width: "w-[36%] @min-[55rem]/dataview:w-64", right: false },
  { key: "rate", label: "devices.columns.liveRate", width: "w-[26%] @min-[55rem]/dataview:w-40", right: true },
  { key: "lastActive", label: "devices.columns.trail", width: "hidden w-53 @min-[55rem]/dataview:table-cell", right: true },
] as const;

export function DevicesLedger({ rows, nowMs, desktop, sort, onSort, onOpen, onRename, onLock }: {
  rows: readonly DeviceRowView[];
  nowMs: number;
  desktop: boolean;
  sort: SortSpec;
  onSort: (key: string) => void;
  onOpen: (row: DeviceRowView) => void;
  onRename: (row: DeviceRowView) => void;
  onLock: (reason: string, active: boolean) => void;
}) {
  const { t } = useTranslation();
  const ledger = useRef<HTMLDivElement>(null);
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);
  const tabRow = rows.some((row) => row.id === focusedRowId) ? focusedRowId : rows[0]?.id;

  useEffect(() => () => {
    onLock("hover", false);
    onLock("focus", false);
  }, [onLock]);

  useEffect(() => {
    if (!desktop) return;
    const focusEdge = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "j" && event.key !== "k") return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, select, button, a, [contenteditable]")) return;
      if (ledger.current?.contains(document.activeElement) || document.querySelector('[role="dialog"], :popover-open')) return;
      const edge = event.key === "j" ? "first-child" : "last-child";
      const targetRow = ledger.current?.querySelector<HTMLElement>(`tbody tr:${edge}`);
      if (targetRow) {
        event.preventDefault();
        targetRow.focus();
      }
    };
    window.addEventListener("keydown", focusEdge);
    return () => window.removeEventListener("keydown", focusEdge);
  }, [desktop]);

  return (
    <div ref={ledger} className="@container/dataview"
      onMouseEnter={() => onLock("hover", true)}
      onMouseLeave={() => onLock("hover", false)}
      onFocus={() => onLock("focus", true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onLock("focus", false);
      }}>
      <LedgerFrame label={t("devices.presetsLabel")}>
        {desktop ? (
          <Table className="table-fixed">
            <TableHeader>
              <tr data-ledger-header="">
                {columns.map(({ key, label, width, right }) => {
                  const active = sort.key === key;
                  const direction = sort.dir === "asc" ? "ascending" : "descending";
                  const Icon = active ? (direction === "ascending" ? ArrowUp : ArrowDown) : ArrowUpDown;
                  const headerGuide = key === "ipv4" ? "deviceIpSource" : key === "lastActive" ? "devicePresence" : null;
                  return (
                    <TableHead key={key} scope="col" data-slot="sort-header" aria-sort={active ? direction : undefined}
                      className={cn(width, right ? "text-right" : "text-left")}>
                      <span className={cn("inline-flex items-center gap-1", right && "flex-row-reverse")}>
                        <button type="button" onClick={() => onSort(key)}
                          className={cn("group inline-flex cursor-pointer items-center gap-1 rounded-control focus-visible:outline-2 focus-visible:outline-accent",
                            right && "flex-row-reverse", active && "text-accent")}>
                          {t(label)}
                          <Icon className={cn("size-3 shrink-0", !active && "text-hint")} aria-hidden="true" />
                        </button>
                        {headerGuide ? <GuideHoverCard topic={headerGuide} facts={[]} /> : null}
                      </span>
                    </TableHead>
                  );
                })}
                <TableHead scope="col" className="w-11"><span className="sr-only">{t("devices.rowActions")}</span></TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} data-ledger-row="" data-row-id={row.id} tabIndex={row.id === tabRow ? 0 : -1}
                  onFocus={() => setFocusedRowId(row.id)}
                  onClick={(event) => {
                    if (event.target instanceof Element && event.target.closest("button, a")) return;
                    if (!window.getSelection()?.toString().trim()) onOpen(row);
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onOpen(row);
                    } else if (["ArrowDown", "j", "ArrowUp", "k"].includes(event.key)) {
                      event.preventDefault();
                      const next = event.key === "ArrowDown" || event.key === "j"
                        ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling;
                      if (next instanceof HTMLElement) next.focus();
                    }
                  }}>
                  <TableCell><DeviceIdentityCell row={row} onOpen={onOpen} onQuickName={onRename} /></TableCell>
                  <TableCell><DeviceNetworkCell row={row} nowMs={nowMs} /></TableCell>
                  <TableCell className="text-right"><DeviceRateCell row={row} /></TableCell>
                  <TableCell className="hidden text-right @min-[55rem]/dataview:table-cell">
                    <DeviceActivityTrailCell row={row} nowMs={nowMs} />
                  </TableCell>
                  <TableCell data-ledger-actions="">
                    <RowActionMenu label={t("devices.rowActions")} items={[
                      { id: "inspect", label: t("devices.inspect"), icon: Eye, onSelect: () => onOpen(row) },
                      { id: "rename", label: t("devices.modal.quickRename"), icon: Pencil, onSelect: () => onRename(row) },
                    ]} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <ul data-slot="data-list" className="tabular-nums">
            {rows.map((row) => (
              <li key={row.id} data-ledger-row="" className={cn(ledgerGridRow, "flex items-center")}>
                <DeviceMobileRow row={row} nowMs={nowMs} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        )}
      </LedgerFrame>
    </div>
  );
}
