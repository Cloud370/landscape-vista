import type { ReactNode, Ref } from "react";
import { Card } from "@/components/ui/card";
import { EmbeddedLedger } from "@/components/ui/ledger-frame";
import { cn } from "@/lib/utils";
import { workspaceContentClass } from "./SectionSubNav";

const inspectorTracks = {
  standard: "lg:grid-cols-[minmax(0,1fr)_20rem]",
  wide: "grid-cols-[minmax(0,1fr)_400px]",
  fluid: "grid-cols-[minmax(0,1fr)_clamp(440px,34%,480px)]",
};

interface WorkspaceFrameProps {
  summary?: ReactNode;
  bar?: ReactNode;
  inspector?: ReactNode;
  inspectorLayout?: keyof typeof inspectorTracks;
  bodyRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}

export function WorkspaceFrame({ summary, bar, inspector, inspectorLayout = "standard", bodyRef, children }: WorkspaceFrameProps) {
  return (
    <div
      data-slot="workspace-frame"
      className="min-w-0 bg-canvas"
    >
      <div data-slot="workspace-content" className={cn(workspaceContentClass, "space-y-3 py-3 sm:space-y-4 sm:py-5 lg:py-6")}>
        {summary}
        <Card padding="none" data-slot="workspace-card">
          {bar}
          <div ref={bodyRef} className={cn(inspector && "grid min-w-0 items-start", inspector && inspectorTracks[inspectorLayout])}>
            <div className="min-w-0">
              <EmbeddedLedger value>{children}</EmbeddedLedger>
            </div>
            {inspector && (inspectorLayout === "standard" ? (
              <div data-slot="workspace-inspector" className="hidden min-w-0 self-stretch border-l border-hairline lg:block">
                <div className="sticky top-[calc(var(--workspace-content-top)+1rem)]">
                  {inspector}
                </div>
              </div>
            ) : inspector)}
          </div>
        </Card>
      </div>
    </div>
  );
}
