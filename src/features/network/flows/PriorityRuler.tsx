import { Globe, Route, Ruler } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { priorityScale, traceFacts, type TraceReading } from "./verdict-model";

export function PriorityRuler({ reading, previous }: { reading: TraceReading; previous?: TraceReading }) {
  const { t } = useTranslation();
  const { ip, dns, winner, tie } = traceFacts(reading);
  const prior = previous && traceFacts(previous).match?.priority;
  const axis = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const hasScale = Boolean(ip || dns);
  useEffect(() => {
    const node = axis.current;
    if (!node || !hasScale) return;
    const observer = new ResizeObserver(([entry]) => { if (entry?.contentRect.width) setWidth(entry.contentRect.width); });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasScale]);
  const { max, step } = priorityScale([ip?.priority ?? 0, dns?.priority ?? 0, prior ?? 0]);
  const x = (value: number) => 12 + Math.max(0, width - 24) * value / max;
  const rows = [
    { key: "destination", title: t(tie && winner === "destination" ? "networkFlows.ui.port" : "networkFlows.detail.destination"), match: ip },
    { key: "dns", title: t("networkFlows.detail.dns"), match: dns },
  ];
  return <div data-slot="priority-evidence" className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-2 text-xs md:grid-cols-[5.5rem_minmax(0,1fr)]">
    {hasScale && <>
      <span className="flex items-center gap-1.5 text-muted"><Ruler className="size-3.5 shrink-0" aria-hidden="true" />{t("networkFlows.inspector.rulePriority")}</span>
      <div ref={axis} className="min-w-0">
        <svg data-slot="priority-ruler" aria-hidden="true" width="100%" height="56" className="block overflow-visible font-mono text-[11px] text-muted">
          <line x1="12" x2={Math.max(12, width - 12)} y1="36" y2="36" stroke="var(--vista-hairline)" />
          {Array.from({ length: 81 }, (_, i) => {
            const pos = x(max * i / 80);
            const major = i % 20 === 0;
            const length = major ? 12 : i % 5 === 0 ? 7 : 3;
            return <g key={i}>
              {major && <text x={pos} y="14" textAnchor="middle" fill="currentColor">{i / 20 * step}</text>}
              <line x1={pos} x2={pos} y1={36-length} y2={36+length} stroke="currentColor" opacity={major ? 0.85 : 0.35} />
            </g>;
          })}
          {prior !== undefined && <line x1={x(prior)} x2={x(prior)} y1="20" y2="52" stroke="currentColor" opacity=".4" strokeWidth="3" />}
        </svg>
      </div>
    </>}
    {rows.map(({ key, title, match }) => {
      const active = key === winner;
      const Icon = key === "dns" ? Globe : Route;
      return <div key={key} className="contents">
        <span className={cn("flex items-center gap-1.5 font-medium", active ? "text-accent" : "text-muted")}><Icon className="size-3.5 shrink-0" aria-hidden="true" />{title}</span>
        <div className="relative flex h-10 items-center px-3 text-muted">
          {!match ? t(key === "dns" ? "networkFlows.ui.noMark" : "networkFlows.ui.miss") : <>
            <div className="absolute inset-x-3 h-px bg-hairline" />
            <div data-priority={match.priority} data-effective={active} style={{ left: x(match.priority) }}
              className={cn("absolute flex items-center motion-safe:transition-[left] motion-safe:duration-200", active && "text-accent")}>
              <div className={cn("absolute bottom-0 w-px bg-current opacity-30", key === "dns" ? "h-[80px]" : "h-10")} />
              <span className={cn("absolute size-2 -translate-x-1/2 rounded-full bg-current ring-2 ring-surface", active && "size-2.5")} />
              <span className={cn("absolute flex items-center gap-1 rounded-control px-2 py-1 whitespace-nowrap",
                x(match.priority) > width/2 ? "right-2" : "left-2", active ? "bg-accent-soft font-semibold" : "bg-surface-subtle")}>
                <span className="font-mono text-sm">{match.priority}</span>{t(active ? "networkFlows.ui.wins" : "networkFlows.ui.matched")}
              </span>
            </div>
          </>}
        </div>
      </div>;
    })}
  </div>;
}
