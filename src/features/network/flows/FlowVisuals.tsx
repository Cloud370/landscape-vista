import { Ban, Box, Cable, GitFork, Unplug } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CrossbarExitItem, FlowLane } from "./flows-workbench-model";

export function FlowNumber({ lane }: { lane: FlowLane }) {
  const active = lane.state === "configured" || lane.state === "default";
  return <span className={cn("min-w-[2.75rem] shrink-0 font-mono text-[11px] font-medium tabular-nums",
    active ? "text-accent" : "text-hint")}>{`#${lane.flowId}`}</span>;
}

export function ExitIcon({ kind }: { kind?: CrossbarExitItem["kind"] | "multiple" | "blocked" }) {
  const Icon = kind === "multiple" ? GitFork : kind === "netns" ? Box : kind === "blocked" ? Ban : kind ? Cable : Unplug;
  return <Icon className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />;
}
