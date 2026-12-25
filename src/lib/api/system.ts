import { getBasicSysInfo, getCapabilities } from "@landscape-router/types/api/system-info/system-info.ts";
import { ROUTER_CAPABILITIES } from "@/lib/domain/compatibility";
import type { NormalizedApiError } from "./client";

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function fetchRouterInfo(signal: AbortSignal) {
  const info = await getBasicSysInfo({ signal });
  return {
    version: text(info?.landscape_version),
    hostname: text(info?.host_name),
    system: [text(info?.system_name), text(info?.os_version)].filter(Boolean).join(" ") || null,
    kernel: text(info?.kernel_version),
    architecture: text(info?.cpu_arch),
    startedAt: info?.start_at,
  };
}

export async function fetchRouterCapabilities(signal: AbortSignal) {
  try {
    const flags = await getCapabilities({ signal });
    if (!Array.isArray(flags) || !flags.every((flag) => typeof flag === "string")) return null;
    // Never pass unfamiliar identifiers from a newer router to the translation layer.
    return ROUTER_CAPABILITIES.filter((flag) => flags.includes(flag));
  } catch (error) {
    if ((error as NormalizedApiError).status === 404) return null;
    throw error;
  }
}
