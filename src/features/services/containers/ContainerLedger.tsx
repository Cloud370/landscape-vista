import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import { StatusDot } from "@/components/ui/status-dot";
import "./container-ledgers.css";

type LedgerKind = "docker" | "native" | "docker-images" | "native-images" | "docker-networks" | "native-networks";

export function ContainerLedger({ kind, label, columns, children }: {
  kind: LedgerKind;
  label: string;
  columns: readonly ReactNode[];
  children: ReactNode;
}) {
  return (
    <div role="table" aria-label={label} data-slot="container-ledger" data-ledger={kind} className="container-ledger min-w-0">
      <div role="row" data-slot="container-ledger-header" className="container-ledger-row bg-surface-subtle text-xs font-medium text-muted">
        {columns.map((column, index) => (
          <div key={index} role="columnheader" className="min-w-0 truncate">{column}</div>
        ))}
      </div>
      {children}
    </div>
  );
}

export function LedgerCell({ children, className }: { children: ReactNode; className?: string }) {
  return <div role="cell" className={cn("min-w-0", className)}>{children}</div>;
}

export function LedgerIdentity({ name, detail }: { name: ReactNode; detail?: string | null }) {
  return (
    <LedgerCell>
      <div className="truncate font-medium leading-5 text-ink">{name}</div>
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

export function LedgerMessage({ children }: { children: ReactNode }) {
  return <p className="px-3 py-5 text-sm text-muted">{children}</p>;
}
