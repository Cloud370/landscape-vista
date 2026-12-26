import type { ReactNode } from "react";
import { LedgerFrame } from "@/components/ui/ledger-frame";

export function InsightsLedger({ label, children }: { label: string; children: ReactNode }) {
  return (
    <LedgerFrame label={label}>
      <div className="@container/dataview">
        {children}
      </div>
    </LedgerFrame>
  );
}
