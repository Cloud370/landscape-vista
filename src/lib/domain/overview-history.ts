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

// Keep only the contiguous tail for sparklines, which cannot render holes.
function tail(values: (number | null)[]) {
  return values.slice(values.lastIndexOf(null) + 1) as number[];
}

export function withOverviewHistory(reading: OverviewReading, samples: Sample[]): OverviewSnapshot {
  const window: TrafficWindowData = { all: samples.map((s) => s.total), byWan: {} };
  const wanLinks = reading.wanLinks.map((wan): WanLinkSummary => {
    const points = samples.flatMap((s) => s.links[wan.id] ?? []);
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
