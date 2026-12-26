import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { EmbeddedLedger } from "@/components/ui/ledger-frame";
import { cn } from "@/lib/utils";
import { workspaceContentClass } from "./SectionSubNav";

interface WorkspaceFrameProps {
  summary?: ReactNode;
  bar?: ReactNode;
  inspector?: ReactNode;
  children: ReactNode;
}

export function WorkspaceFrame({ summary, bar, inspector, children }: WorkspaceFrameProps) {
  return (
    <div
      data-slot="workspace-frame"
      className="min-w-0 bg-canvas"
    >
      <div data-slot="workspace-content" className={cn(workspaceContentClass, "space-y-3 py-3 sm:space-y-4 sm:py-5 lg:py-6")}>
        {summary}
        <Card padding="none" data-slot="workspace-card">
          {bar}
          <div className={cn(inspector && "grid items-start lg:grid-cols-[minmax(0,1fr)_20rem]")}>
            <div className="min-w-0">
              <EmbeddedLedger value>{children}</EmbeddedLedger>
            </div>
            {inspector && (
              <div data-slot="workspace-inspector" className="hidden min-w-0 self-stretch border-l border-hairline lg:block">
                <div className="sticky top-[calc(var(--workspace-content-top)+1rem)]">
                  {inspector}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
