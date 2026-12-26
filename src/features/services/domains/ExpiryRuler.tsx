import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { certificateDays, expiryBucket, expiryBuckets, type Certificate, type ExpiryBucket, type ExpiryFilter } from "./workbench-model";

const bucketTone: Record<ExpiryBucket, string> = {
  expired: "bg-danger", urgent: "bg-warn", soon: "bg-warn", later: "bg-muted", beyond: "bg-muted", unknown: "bg-hint",
};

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
  type Mark = { at: number; points: typeof points };
  const marks: Mark[] = [];
  for (const point of points.filter(({ days }) => days != null && days > 0 && days <= 90)
    .sort((a, b) => a.days! - b.days!)) {
    const at = point.days! / 90;
    const last = marks.at(-1);
    if (last && (at - last.at) * width < 24) last.points.push(point);
    else marks.push({ at, points: [point] });
  }

  function toggleBucket(bucket: ExpiryBucket) {
    const active = filter && "bucket" in filter && filter.bucket === bucket;
    onChange(active ? null : { bucket });
  }

  return (
    <section aria-label={t("domains.ruler")} className="border-b border-hairline py-1.5">
      <div className="flex min-h-14 items-start gap-1">
        <GuideHoverCard topic="certExpiryRuler" facts={[]} />
        <button type="button" onClick={() => toggleBucket("expired")} className="mt-1.5 shrink-0 cursor-pointer rounded-control px-1 py-1 text-[11px] text-danger hover:bg-danger/10 focus-visible:outline-accent">
          {t("domains.bucket.expired")}
        </button>
        <div className="min-w-0 flex-1 px-2.5">
          <div ref={axis} className="relative h-8 border-b border-hairline">
            <div className="absolute inset-y-0 left-0 w-[7.7778%] bg-danger/[0.06]" />
            <div className="absolute inset-y-0 left-[7.7778%] w-[25.5556%] bg-warn/[0.06]" />
            {[0, 7, 30, 60, 90].map((day) => (
              <span key={day} style={{ left: `${day / 90 * 100}%` }} className="absolute bottom-0 translate-y-full text-[10px] tabular-nums text-muted">
                <span className="absolute -top-1 h-1 border-l border-hairline" />
                <span className="block -translate-x-1/2 whitespace-nowrap pt-0.5">{day === 90 ? t("domains.days", { count: day }) : day}</span>
              </span>
            ))}
            {marks.map((mark) => {
              const first = mark.points[0]!;
              const active = filter && "certificates" in filter
                && mark.points.every(({ cert }) => filter.certificates.some((item) => item.id ? item.id === cert.id : item.name === cert.name));
              return (
                <div key={first.cert.id ?? first.cert.name} style={{ left: `${mark.at * 100}%` }} className="absolute inset-y-0 z-10 flex -translate-x-1/2 items-center">
                  <Tooltip content={
                    <div className="grid max-h-60 gap-2 overflow-y-auto">
                      {mark.points.map(({ cert, days }) => (
                        <div key={cert.id ?? cert.name} className="grid gap-0.5">
                          <strong>{cert.name} · {t("domains.daysLeft", { count: Math.ceil(days!) })}</strong>
                          <span className="font-mono text-muted">{cert.domains.join(", ") || t("domains.value.unconfigured")}</span>
                          <span>{t(cert.autoRenew ? "domains.rulerRenewOn" : "domains.rulerRenewOff")}</span>
                        </div>
                      ))}
                    </div>
                  }>
                    <button
                      type="button"
                      aria-label={mark.points.map(({ cert }) => cert.name).join(", ")}
                      aria-pressed={Boolean(active)}
                      onClick={() => onChange(active ? null : { certificates: mark.points.map(({ cert }) => cert) })}
                      className={cn("relative grid h-8 w-6 cursor-pointer place-items-center rounded-control outline-accent hover:bg-surface-subtle focus-visible:outline-2", active && "bg-accent-soft")}
                    >
                      <span className={cn("size-1.5 rounded-full", bucketTone[first.bucket])} />
                      {mark.points.length > 1 && <span className="absolute right-0 top-0.5 text-[9px] font-semibold leading-none text-muted">{mark.points.length}</span>}
                    </button>
                  </Tooltip>
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-0.5 grid shrink-0">
          {(["beyond", "unknown"] as const).map((bucket) => (
            <button key={bucket} type="button" onClick={() => toggleBucket(bucket)} className="cursor-pointer rounded-control px-1 text-left text-[11px] leading-4 text-muted hover:bg-surface-subtle focus-visible:outline-accent">
              {t(`domains.bucket.${bucket}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {expiryBuckets.map((bucket) => {
          const active = filter && "bucket" in filter && filter.bucket === bucket;
          return (
            <button key={bucket} type="button" aria-pressed={Boolean(active)} onClick={() => toggleBucket(bucket)}
              className={cn("inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-control border px-1.5 text-[11px] tabular-nums outline-accent focus-visible:outline-2",
                active ? "border-accent/40 bg-accent-soft text-ink" : "border-hairline text-muted hover:bg-surface-subtle")}>
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", bucketTone[bucket])} />
              {t(`domains.bucket.${bucket}`)}
              <span className="font-semibold">{points.filter((point) => point.bucket === bucket).length}</span>
            </button>
          );
        })}
        {filter && (
          <button type="button" onClick={() => onChange(null)} className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-control px-1.5 text-xs text-accent outline-accent focus-visible:outline-2">
            <X className="size-3" />{t("domains.clearExpiry")}
          </button>
        )}
      </div>
    </section>
  );
}
