import { createContext, useContext, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ledgerHeaderClass, ledgerRowClass } from "./table";
import { LedgerSkeleton } from "./workbench-skeleton";

export const ledgerGridHeader = cn(ledgerHeaderClass, "items-center px-4 sm:px-5");
export const ledgerGridRow = cn(ledgerRowClass, "px-4 sm:px-5");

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
  children?: ReactNode;
}

export function LedgerFrame({ label, header, headerClassName, state, children }: LedgerFrameProps) {
  const embedded = useContext(EmbeddedLedger);
  return (
    <section
      data-slot="ledger-frame"
      aria-label={label}
      className={cn(
        "min-w-0 overflow-x-auto [&_[data-ledger-actions]]:justify-self-end [&_[data-ledger-actions]]:text-right [&_[data-ledger-actions]]:whitespace-nowrap [&_td[data-ledger-actions]]:w-px [&_th[data-ledger-actions]]:w-px",
        !embedded && "rounded-card border border-hairline bg-surface shadow-card",
      )}
    >
      {header && <div data-ledger-header="" className={cn(headerClassName, ledgerGridHeader)}>{header}</div>}
      {state?.kind === "loading" ? <LedgerSkeleton label={state.message} /> : state ? (
        <div data-slot="ledger-state" data-state={state.kind} className="grid justify-items-center gap-2 px-4 py-8 text-center text-sm text-muted">
          <p role="status">{state.message}</p>
          {state.action}
        </div>
      ) : children}
    </section>
  );
}
