import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { cn } from "@/lib/utils";
import type { SortSpec } from "@/lib/domain/collection";
import { DeviceActivityTrailCell, DeviceIdentityCell, DeviceNetworkCell, DeviceRateCell } from "./DeviceCells";
import { DeviceMobileRow } from "./DeviceMobileRow";
import type { DeviceRowView } from "./devices-model";

const columns = [
  { key: "device", label: "devices.columns.device", width: "w-auto", right: false },
  { key: "ipv4", label: "devices.columns.network", width: "w-[34%] @min-[55rem]/dataview:w-56", right: false },
  { key: "rate", label: "devices.columns.activity", width: "w-[24%] @min-[55rem]/dataview:w-44", right: true },
  { key: "lastActive", label: "devices.columns.trail", width: "hidden w-50 @min-[55rem]/dataview:table-cell", right: true },
] as const;

export function DevicesLedger({ rows, nowMs, maxRateBps, desktop, sort, onSort, onOpen, onRename, onLock }: {
  rows: readonly DeviceRowView[];
  nowMs: number;
  maxRateBps: number;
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
          <table className="w-full table-fixed border-collapse tabular-nums">
            <thead>
              <tr data-ledger-header="">
                {columns.map(({ key, label, width, right }) => {
                  const active = sort.key === key;
                  const direction = sort.dir === "asc" ? "ascending" : "descending";
                  const Icon = active ? (direction === "ascending" ? ArrowUp : ArrowDown) : ArrowUpDown;
                  return (
                    <th key={key} scope="col" data-slot="sort-header" aria-sort={active ? direction : undefined}
                      className={cn("px-2 whitespace-nowrap", width, right ? "text-right" : "text-left")}>
                      <button type="button" onClick={() => onSort(key)}
                        className={cn("group inline-flex cursor-pointer items-center gap-1 rounded-control focus-visible:outline-2 focus-visible:outline-accent",
                          right && "flex-row-reverse", active && "text-accent")}>
                        {t(label)}
                        <Icon className={cn("size-3 shrink-0", !active && "opacity-0 group-hover:opacity-75 group-focus-visible:opacity-75")} aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
                <th scope="col" className="w-11"><span className="sr-only">{t("devices.rowActions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-ledger-row="" data-row-id={row.id} tabIndex={row.id === tabRow ? 0 : -1}
                  className="cursor-pointer hover:bg-surface-subtle/65 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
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
                  <td className="px-2"><DeviceIdentityCell row={row} onOpen={onOpen} onQuickName={onRename} /></td>
                  <td className="px-2"><DeviceNetworkCell row={row} nowMs={nowMs} /></td>
                  <td className="px-2 text-right"><DeviceRateCell row={row} maxDeviceRateBps={maxRateBps} /></td>
                  <td className="hidden px-2 text-right @min-[55rem]/dataview:table-cell">
                    <DeviceActivityTrailCell row={row} nowMs={nowMs} />
                  </td>
                  <td data-ledger-actions="" className="px-2">
                    <RowActionMenu label={t("devices.rowActions")} items={[
                      { id: "inspect", label: t("devices.inspect"), icon: Eye, onSelect: () => onOpen(row) },
                      { id: "rename", label: t("devices.modal.quickRename"), icon: Pencil, onSelect: () => onRename(row) },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul data-slot="data-list" className="tabular-nums">
            {rows.map((row) => (
              <li key={row.id} data-ledger-row="" className="flex items-center px-1 hover:bg-surface-subtle/65">
                <DeviceMobileRow row={row} nowMs={nowMs} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        )}
      </LedgerFrame>
    </div>
  );
}
