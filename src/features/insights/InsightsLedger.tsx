import type { ReactNode } from "react";
import { LedgerFrame } from "@/components/ui/ledger-frame";

export function InsightsLedger({ label, children }: { label: string; children: ReactNode }) {
  return (
    <LedgerFrame label={label}>
      <div className="@container/dataview [&_[data-slot=data-table]_thead]:h-8 [&_[data-slot=data-table]_thead_th]:py-1 [&_[data-slot=data-table]_tr[data-row-id]]:h-13">
        {children}
      </div>
    </LedgerFrame>
  );
}
