import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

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
  children?: ReactNode;
}

export function LedgerFrame({ label, header, headerClassName, state, children }: LedgerFrameProps) {
  return (
    <section
      data-slot="ledger-frame"
      aria-label={label}
      className="min-w-0 overflow-x-auto border-b border-hairline [&_[data-ledger-actions]]:justify-self-end [&_[data-ledger-actions]]:text-right [&_[data-ledger-actions]]:whitespace-nowrap [&_td[data-ledger-actions]]:w-px [&_th[data-ledger-actions]]:w-px [&_[data-ledger-header]]:h-8 [&_[data-ledger-header]]:border-b [&_[data-ledger-header]]:border-hairline [&_[data-ledger-header]]:bg-surface-subtle/50 [&_[data-ledger-header]]:text-xs [&_[data-ledger-header]]:font-medium [&_[data-ledger-header]]:text-muted [&_[data-ledger-header]_th]:font-medium [&_[data-ledger-row]]:min-h-13 [&_[data-ledger-row]+[data-ledger-row]]:border-t [&_[data-ledger-row]+[data-ledger-row]]:border-hairline [&_tr[data-ledger-row]]:h-13"
    >
      {header && <div data-ledger-header="" className={cn("items-center", headerClassName)}>{header}</div>}
      {state ? (
        <div data-slot="ledger-state" data-state={state.kind} className="grid justify-items-center gap-2 px-4 py-8 text-center text-sm text-muted">
          <p role="status">{state.message}</p>
          {state.action}
        </div>
      ) : children}
    </section>
  );
}
