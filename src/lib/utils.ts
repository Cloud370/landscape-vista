import type { TFunction } from "i18next";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface FormattedSpeed {
  value: string;
  unit: "bps" | "Kbps" | "Mbps" | "Gbps";
}

export function formatBitRate(bitsPerSec: number): FormattedSpeed {
  const safe = Number.isFinite(bitsPerSec) && bitsPerSec > 0 ? bitsPerSec : 0;
  if (safe >= 1_000_000_000) {
    return { value: (safe / 1_000_000_000).toFixed(2), unit: "Gbps" };
  }
  if (safe >= 1_000_000) {
    return { value: (safe / 1_000_000).toFixed(1), unit: "Mbps" };
  }
  if (safe >= 1_000) {
    return { value: (safe / 1_000).toFixed(0), unit: "Kbps" };
  }
  return { value: safe.toFixed(0), unit: "bps" };
}

export function formatBitRateInline(bitsPerSec: number): string {
  const { value, unit } = formatBitRate(bitsPerSec);
  return `${value} ${unit}`;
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

export function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return safe.toLocaleString("en-US");
}
