import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";
import { SectionSubNav, workspaceContentClass } from "./SectionSubNav";

interface WorkspaceFrameProps {
  section?: VistaSectionMeta;
  bar?: ReactNode;
  inspector?: ReactNode;
  children: ReactNode;
}

export function WorkspaceFrame({ section, bar, inspector, children }: WorkspaceFrameProps) {
  return (
    <div
      data-slot="workspace-frame"
      className="min-w-0 min-h-[calc(var(--workspace-height,100dvh-3rem)-4rem-env(safe-area-inset-bottom))] bg-surface md:min-h-[var(--workspace-height,calc(100dvh-3rem))]"
    >
      {section && <SectionSubNav section={section} />}
      <div data-slot="workspace-content" className={workspaceContentClass}>
        {bar}
        <div className={cn(inspector && "grid items-start lg:grid-cols-[minmax(0,1fr)_20rem]")}>
          <div className="min-w-0">{children}</div>
          {inspector && (
            <div data-slot="workspace-inspector" className="hidden min-w-0 self-stretch border-l border-hairline lg:block">
              {inspector}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
