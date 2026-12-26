import { createContext, useContext, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { LedgerSkeleton } from "./workbench-skeleton";

export const EmbeddedLedger = createContext(false);

interface LedgerState {
  kind: "loading" | "unconfigured" | "filteredEmpty" | "unavailable" | "error";
  message: string;
  action?: ReactNode;
}

interface LedgerFrameProps {
  label: string;
  header?: ReactNode;
  headerClassName?: string;
  state?: LedgerState;
  rowSizing?: "scale" | "fixed";
  children?: ReactNode;
}

export function LedgerFrame({ label, header, headerClassName, state, rowSizing = "scale", children }: LedgerFrameProps) {
  const embedded = useContext(EmbeddedLedger);
  return (
    <section
      data-slot="ledger-frame"
      aria-label={label}
      className={cn(
        "min-w-0 overflow-x-auto [&_[data-ledger-actions]]:justify-self-end [&_[data-ledger-actions]]:text-right [&_[data-ledger-actions]]:whitespace-nowrap [&_td[data-ledger-actions]]:w-px [&_th[data-ledger-actions]]:w-px [&_[data-ledger-header]]:h-9 [&_[data-ledger-header]]:border-b [&_[data-ledger-header]]:border-hairline [&_[data-ledger-header]]:bg-surface-subtle/60 [&_[data-ledger-header]]:text-xs [&_[data-ledger-header]]:font-medium [&_[data-ledger-header]]:text-muted [&_[data-ledger-header]_th]:font-medium [&_[data-ledger-row]+[data-ledger-row]]:border-t [&_[data-ledger-row]+[data-ledger-row]]:border-hairline",
        rowSizing === "fixed" ? "[&_[data-ledger-row]]:min-h-[56px] [&_tr[data-ledger-row]]:h-[56px]"
          : "[&_[data-ledger-row]]:min-h-14 [&_tr[data-ledger-row]]:h-14",
        !embedded && "rounded-card border border-hairline bg-surface shadow-card",
      )}
    >
      {header && <div data-ledger-header="" className={cn("items-center", headerClassName)}>{header}</div>}
      {state?.kind === "loading" ? <LedgerSkeleton label={state.message} /> : state ? (
        <div data-slot="ledger-state" data-state={state.kind} className="grid justify-items-center gap-2 px-4 py-8 text-center text-sm text-muted">
          <p role="status">{state.message}</p>
          {state.action}
        </div>
      ) : children}
    </section>
  );
}
