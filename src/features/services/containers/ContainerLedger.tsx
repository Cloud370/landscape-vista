import { ledgerText } from "@/components/ui/table";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import { LedgerFrame, ledgerGridHeader, ledgerGridRow } from "@/components/ui/ledger-frame";
import { StatusDot } from "@/components/ui/status-dot";
import "./container-ledgers.css";

export const containerLedgerRow = cn("container-ledger-row text-xs", ledgerGridRow);

type LedgerKind = "docker" | "native" | "docker-images" | "native-images" | "docker-networks" | "native-networks";

export function ContainerLedger({ kind, label, columns, children }: {
  kind: LedgerKind;
  label: string;
  columns: readonly ReactNode[];
  children: ReactNode;
}) {
  return (
    <div className="container-ledger">
      <LedgerFrame label={label}>
        <div role="table" aria-label={label} data-slot="container-ledger" data-ledger={kind} className="min-w-0">
          <div role="row" data-ledger-header="" className={cn("container-ledger-row", ledgerGridHeader)}>
            {columns.map((column, index) => (
              <div key={index} role="columnheader" data-ledger-actions={index === columns.length - 1 ? "" : undefined}
                className="min-w-0 truncate">{column}</div>
            ))}
          </div>
          {children}
        </div>
      </LedgerFrame>
    </div>
  );
}

export function LedgerCell({ children, className, actions }: { children: ReactNode; className?: string; actions?: boolean }) {
  return <div role="cell" data-ledger-actions={actions ? "" : undefined} className={cn("min-w-0", className)}>{children}</div>;
}

export function LedgerIdentity({ name, detail }: { name: ReactNode; detail?: string | null }) {
  return (
    <LedgerCell>
      <div className={cn("truncate leading-5", ledgerText.name)}>{name}</div>
      {detail ? <div className="text-xs"><TruncateMiddle value={detail} maxLen={39} mono tone="muted" className="block" /></div> : null}
    </LedgerCell>
  );
}

export function LedgerState({ label, running, detail }: { label: string; running: boolean; detail?: string | null }) {
  return (
    <LedgerCell>
      <div className="flex min-w-0 items-center gap-1.5">
        <StatusDot size="sm" tone={running ? "healthy" : "hint"} hollow={!running} />
        <span className="truncate">{label}</span>
      </div>
      {detail ? <div className="truncate pl-3 text-xs text-muted">{detail}</div> : null}
    </LedgerCell>
  );
}
