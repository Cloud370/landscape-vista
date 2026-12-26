import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  certificateDays, certificateKey, expiryBucket, expiryBuckets,
  type Certificate, type ExpiryBucket, type ExpiryFilter,
} from "./workbench-model";

const bucketTone: Record<ExpiryBucket, string> = {
  expired: "bg-danger", urgent: "bg-warn", soon: "bg-warn", later: "bg-muted", beyond: "bg-muted", unknown: "bg-hint",
};

const ticks = [0, 7, 30, 60, 90] as const;
const bands = [
  { from: 0, to: 7, tone: "bg-danger/15" },
  { from: 7, to: 30, tone: "bg-warn/16" },
  { from: 30, to: 60, tone: "bg-accent/10" },
  { from: 60, to: 90, tone: "bg-surface-subtle" },
];

function position(days: number) {
  return `${days / 90 * 100}%`;
}

export function ExpiryRuler({ certificates, now, filter, onChange }: {
  certificates: readonly Certificate[];
  now: number;
  filter: ExpiryFilter | null;
  onChange: (filter: ExpiryFilter | null) => void;
}) {
  const { t } = useTranslation();
  const axis = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);
  useEffect(() => {
    if (!axis.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(axis.current);
    return () => observer.disconnect();
  }, []);

  const points = certificates.map((cert) => {
    const days = certificateDays(cert, now);
    return { cert, days, bucket: expiryBucket(days) };
  });
  const counts: Record<ExpiryBucket, number> = { expired: 0, urgent: 0, soon: 0, later: 0, beyond: 0, unknown: 0 };
  points.forEach(({ bucket }) => { counts[bucket]++; });

  const marks: { day: number; points: typeof points }[] = [];
  for (const point of points.filter(({ days }) => days != null && days > 0 && days <= 90)
    .sort((a, b) => a.days! - b.days!)) {
    const day = point.days!;
    const last = marks.at(-1);
    if (last && (day - last.day) / 90 * width < 24) last.points.push(point);
    else marks.push({ day, points: [point] });
  }
  const selected = new Set(filter && "certificates" in filter ? filter.certificates.map(certificateKey) : []);
  const selectedBucket = filter && "bucket" in filter ? filter.bucket : null;
  const toggleBucket = (bucket: ExpiryBucket) => onChange(selectedBucket === bucket ? null : { bucket });

  function endStation(bucket: "expired" | "beyond" | "unknown") {
    const active = selectedBucket === bucket;
    return (
      <button key={bucket} type="button" aria-pressed={active} onClick={() => toggleBucket(bucket)}
        className={cn("group grid min-w-0 cursor-pointer justify-items-center gap-1 rounded-control px-0.5 pb-0.5 text-[0.625rem] whitespace-nowrap text-muted outline-accent hover:text-ink focus-visible:outline-2 sm:px-1.5 sm:text-[0.6875rem]",
          active && "bg-accent-soft text-accent")}>
        <span aria-hidden="true" className="flex h-7 items-center">
          <span className={cn("grid size-5 place-items-center rounded-full border border-hairline bg-surface-subtle group-hover:border-accent/45",
            active && "border-accent/45 bg-accent-soft")}>
            <span className={cn("size-1.5 rounded-full", counts[bucket] ? bucketTone[bucket] : "border border-hint/65")} />
          </span>
        </span>
        {t(`domains.bucket.${bucket}`)}
      </button>
    );
  }

  return (
    <section aria-label={t("domains.ruler")} className="space-y-3 border-b border-hairline bg-surface-subtle/30 px-4 py-3 sm:px-5 lg:px-6">
      <div data-slot="certificate-expiry-controls" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-xs font-semibold text-ink">{t("domains.rulerTitle")}</h2>
          <GuideHoverCard
            topic="certExpiryRuler"
            facts={[
              { label: t("domains.views.certificates"), value: String(certificates.length) },
              ...(counts.urgent + counts.soon > 0 ? [{ label: t("domains.bucket.soon"), value: String(counts.urgent + counts.soon) }] : []),
              ...(counts.expired > 0 ? [{ label: t("domains.bucket.expired"), value: String(counts.expired) }] : []),
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {expiryBuckets.map((bucket) => (
            <button key={bucket} type="button" aria-pressed={selectedBucket === bucket} onClick={() => toggleBucket(bucket)}
              className={cn("inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-control border px-1.5 text-[0.6875rem] tabular-nums outline-accent focus-visible:outline-2",
                selectedBucket === bucket ? "border-accent/40 bg-accent-soft text-ink" : "border-hairline bg-surface text-muted hover:bg-surface-subtle")}>
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", bucketTone[bucket])} />
              {t(`domains.bucket.${bucket}`)}
              <span className="font-semibold text-ink">{counts[bucket]}</span>
            </button>
          ))}
          {filter && (
            <button type="button" onClick={() => onChange(null)}
              className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-control px-1.5 text-xs text-accent outline-accent focus-visible:outline-2">
              <X className="size-3" aria-hidden="true" />{t("domains.clearExpiry")}
            </button>
          )}
        </div>
      </div>

      <div data-slot="certificate-expiry-scale"
        className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-start gap-2 rounded-control border border-hairline bg-surface px-2 pt-1.5 pb-2 sm:gap-3 sm:px-3">
        {endStation("expired")}
        <div className="min-w-0">
          <div ref={axis} className="relative h-7">
            <div aria-hidden="true" className="absolute inset-x-0 top-1/2 flex h-2.5 -translate-y-1/2 overflow-hidden rounded-full border border-hairline bg-surface-subtle">
              {bands.map(({ from, to, tone }) => <span key={from} className={tone} style={{ width: position(to - from) }} />)}
            </div>
            {ticks.map((day) => (
              <span key={day} aria-hidden="true" style={{ left: position(day) }}
                className="absolute top-1.5 bottom-0.5 border-l border-hairline" />
            ))}
            {marks.map((mark) => {
              const first = mark.points[0]!;
              const active = mark.points.every(({ cert }) => selected.has(certificateKey(cert)));
              return (
                <div key={certificateKey(first.cert)} style={{ left: position(mark.day) }}
                  className="absolute inset-y-0 z-10 flex -translate-x-1/2 items-center">
                  <Tooltip content={
                    <div className="grid max-h-60 gap-2 overflow-y-auto">
                      {mark.points.map(({ cert, days }) => (
                        <div key={certificateKey(cert)} className="grid gap-0.5">
                          <strong>{cert.name} · {t("domains.daysLeft", { count: Math.ceil(days!) })}</strong>
                          <span className="font-mono text-muted">{cert.domains.join(", ") || t("domains.value.unconfigured")}</span>
                          <span>{t(cert.autoRenew ? "domains.rulerRenewOn" : "domains.rulerRenewOff")}</span>
                        </div>
                      ))}
                    </div>
                  }>
                    <button type="button" aria-label={mark.points.map(({ cert }) => cert.name).join(", ")}
                      aria-pressed={active} onClick={() => onChange(active ? null : { certificates: mark.points.map(({ cert }) => cert) })}
                      className={cn("relative grid h-7 w-6 cursor-pointer place-items-center rounded-control outline-accent hover:bg-accent-soft/60 focus-visible:outline-2",
                        active && "bg-accent-soft")}>
                      <span aria-hidden="true" className={cn("size-2 rounded-full ring-2 ring-surface", bucketTone[first.bucket],
                        mark.points.length > 1 && "size-2.5 outline outline-hairline", active && "outline-2 outline-accent")} />
                      {mark.points.length > 1 && <span className="absolute right-0 top-0 text-[0.5625rem] font-semibold leading-none text-muted">{mark.points.length}</span>}
                    </button>
                  </Tooltip>
                </div>
              );
            })}
          </div>
          <div className="relative mt-1 h-4 text-[0.625rem] leading-4 whitespace-nowrap text-muted tabular-nums sm:text-[0.6875rem]">
            {ticks.map((day) => (
              <span key={day} data-slot="certificate-expiry-tick" style={{ left: position(day) }}
                className={cn("absolute", day === 90 ? "-translate-x-full" : "-translate-x-1/2")}>
                {day === 0 ? day : t("domains.days", { count: day })}
              </span>
            ))}
          </div>
        </div>
        {endStation("beyond")}
        {endStation("unknown")}
      </div>
    </section>
  );
}
