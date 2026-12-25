import type { OverviewSnapshot, TrafficWindowData, WanLinkSummary } from "./overview";
import type { OverviewReading } from "./overview-live";

export function overviewSample(reading: OverviewReading) {
  const at = Date.parse(reading.updatedAtIso);
  const timeLabel = new Date(at).toTimeString().slice(0, 8);
  function point(download: number | null, upload: number | null, latencyMs: number | null) {
    return {
      timeLabel, latencyMs,
      downloadMbps: download === null ? null : download / 1_000_000,
      uploadMbps: upload === null ? null : upload / 1_000_000,
    };
  }
  return {
    at, cpu: reading.vitals.cpuPct, memory: reading.vitals.memoryPct,
    total: point(reading.totalDownloadBps, reading.totalUploadBps, reading.primaryLatencyMs),
    links: Object.fromEntries(reading.wanLinks.map((wan) =>
      [wan.id, point(wan.downloadBps, wan.uploadBps, wan.latencyMs)])),
  };
}

type Sample = ReturnType<typeof overviewSample>;
type RatePoint = Sample["total"];

const SAMPLE_GAP_MS = 30_000;
const GAP_POINT: RatePoint = { timeLabel: "", downloadMbps: null, uploadMbps: null, latencyMs: null };

// Keep only the contiguous tail for sparklines, which cannot render holes.
function tail(values: (number | null)[]) {
  return values.slice(values.lastIndexOf(null) + 1) as number[];
}

function seriesWithGaps(samples: Sample[], pick: (sample: Sample) => RatePoint | undefined): RatePoint[] {
  const out: RatePoint[] = [];
  let prevAt: number | null = null;
  for (const sample of samples) {
    const point = pick(sample);
    if (!point) continue;
    if (prevAt !== null && sample.at - prevAt > SAMPLE_GAP_MS) {
      out.push(GAP_POINT);
    }
    out.push(point);
    prevAt = sample.at;
  }
  return out;
}

export function withOverviewHistory(reading: OverviewReading, samples: Sample[]): OverviewSnapshot {
  const window: TrafficWindowData = { all: seriesWithGaps(samples, (s) => s.total), byWan: {} };
  const wanLinks = reading.wanLinks.map((wan): WanLinkSummary => {
    const points = seriesWithGaps(samples, (s) => s.links[wan.id]);
    window.byWan[wan.id] = points;
    return { ...wan, sparklineMs: wan.probeEnabled ? tail(points.slice(-20).map((p) => p.latencyMs)) : [] };
  });
  const history = samples.length < 2 ? undefined : {
    cpuPct: samples.map((s) => s.cpu),
    memoryPct: tail(samples.map((s) => s.memory)),
    minutes: Math.max(0, Math.ceil((samples.at(-1)!.at - samples[0]!.at) / 60_000)),
  };
  return {
    ...reading, wanLinks,
    vitals: { ...reading.vitals, history },
    seriesByRange: { sample: window },
  };
}
