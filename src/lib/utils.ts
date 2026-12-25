import type { TFunction } from "i18next";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface FormattedSpeed {
  value: string;
  unit: "" | "bps" | "Kbps" | "Mbps" | "Gbps";
}

export function formatBitRate(bitsPerSec: number | null): FormattedSpeed {
  if (bitsPerSec === null || !Number.isFinite(bitsPerSec) || bitsPerSec < 0) return { value: "--", unit: "" };
  if (bitsPerSec >= 1_000_000_000) {
    return { value: (bitsPerSec / 1_000_000_000).toFixed(2), unit: "Gbps" };
  }
  if (bitsPerSec >= 1_000_000) {
    return { value: (bitsPerSec / 1_000_000).toFixed(1), unit: "Mbps" };
  }
  if (bitsPerSec >= 1_000) {
    const kbps = bitsPerSec / 1_000;
    return { value: kbps >= 100 ? kbps.toFixed(0) : kbps >= 10 ? kbps.toFixed(1) : kbps.toFixed(2), unit: "Kbps" };
  }
  return { value: bitsPerSec.toFixed(0), unit: "bps" };
}

/** Formats bit rates to 3 significant digits (e.g. 561 bps, 17.0 Kbps, 54.1 Mbps, 124 Mbps). */
export function formatCompactBitRate(bitsPerSec: number | null): FormattedSpeed {
  if (bitsPerSec === null || !Number.isFinite(bitsPerSec) || bitsPerSec < 0) return { value: "--", unit: "" };
  const sig3 = (val: number) => (val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2));
  if (bitsPerSec >= 1_000_000_000) {
    return { value: sig3(bitsPerSec / 1_000_000_000), unit: "Gbps" };
  }
  if (bitsPerSec >= 1_000_000) {
    return { value: sig3(bitsPerSec / 1_000_000), unit: "Mbps" };
  }
  if (bitsPerSec >= 1_000) {
    return { value: sig3(bitsPerSec / 1_000), unit: "Kbps" };
  }
  return { value: Math.round(bitsPerSec).toString(), unit: "bps" };
}

export function formatBitRateInline(bitsPerSec: number | null): string {
  const { value, unit } = formatBitRate(bitsPerSec);
  return unit ? `${value} ${unit}` : value;
}

interface FormattedBytes {
  value: string;
  unit: "" | "B" | "KB" | "MB" | "GB" | "TB";
}

function sig3(val: number): string {
  return val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2);
}

/** Formats cumulative bytes to 3 significant digits (e.g. 840 B, 24.5 KB, 386 MB, 1.42 GB). */
export function formatCompactBytes(bytes: number | null): FormattedBytes {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return { value: "--", unit: "" };
  const KB = 1024;
  const MB = KB * 1024;
  const GB = MB * 1024;
  const TB = GB * 1024;
  if (bytes >= TB) return { value: sig3(bytes / TB), unit: "TB" };
  if (bytes >= GB) return { value: sig3(bytes / GB), unit: "GB" };
  if (bytes >= MB) return { value: sig3(bytes / MB), unit: "MB" };
  if (bytes >= KB) return { value: sig3(bytes / KB), unit: "KB" };
  return { value: Math.round(bytes).toString(), unit: "B" };
}

export function formatBytesInline(bytes: number | null): string {
  const { value, unit } = formatCompactBytes(bytes);
  return unit ? `${value} ${unit}` : value;
}

export function formatLatency(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "--";
  return `${Math.round(ms)} ms`;
}

export function formatUptime(t: TFunction, hours: number) {
  return hours >= 24
    ? t("overview.uptimeDays", { days: Math.floor(hours / 24), hours: hours % 24 })
    : t("overview.uptime", { hours });
}

export function formatNumber(value: number | null): string {
  if (value === null) return "--";
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return safe.toLocaleString("en-US");
}
