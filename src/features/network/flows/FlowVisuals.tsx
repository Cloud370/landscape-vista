import { Ban, Box, Cable, GitFork, Unplug } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CrossbarExitItem, FlowLane } from "./flows-workbench-model";

export function FlowNumber({ lane }: { lane: FlowLane }) {
  const active = lane.state === "configured" || lane.state === "default";
  return <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-badge px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums",
    active ? "bg-accent-soft/70 text-accent" : "bg-surface-subtle text-muted")}>
    <span aria-hidden="true" className={cn("size-1.5 rounded-full", active ? "bg-accent/75" : "bg-muted/60")} />
    {`#${lane.flowId}`}
  </span>;
}

export function ExitIcon({ kind }: { kind?: CrossbarExitItem["kind"] | "multiple" | "blocked" }) {
  const Icon = kind === "multiple" ? GitFork : kind === "netns" ? Box : kind === "blocked" ? Ban : kind ? Cable : Unplug;
  return <Icon className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />;
}

export function FamilyDots({ exit }: { exit: CrossbarExitItem }) {
  return <span aria-hidden="true" className="inline-flex shrink-0 gap-1.5 font-mono text-[11px]">
    {([exit.ipv4Route, exit.ipv6Route]).map((route, index) =>
      <span key={index} className="flex items-center gap-1">
        <span className={cn("size-1.5 rounded-full", route.state !== "observed" ? "border border-hint" :
          route.health === "healthy" ? "bg-healthy" : route.health === "unhealthy" ? "bg-danger" : "bg-muted/60")} />
        {index ? "v6" : "v4"}
      </span>)}
  </span>;
}
