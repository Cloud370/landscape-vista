export const MIN_SUPPORTED_LANDSCAPE_VERSION = "0.29.0";
export const SUPPORTED_LANDSCAPE_SERIES = MIN_SUPPORTED_LANDSCAPE_VERSION.split(".").slice(0, 2).join(".");
export const LANDSCAPE_RELEASES_URL = "https://github.com/ThisSeanZhang/landscape/releases";
export const LANDSCAPE_DOCS_URL = "https://landscape.whileaway.dev/";

export const ROUTER_CAPABILITIES = ["gateway", "metric_persistent", "mem_track", "container"] as const;
export type BackendCapability = typeof ROUTER_CAPABILITIES[number];
export type RouterCompatibility = "supported" | "outdated" | "newer" | "unknown";

const minimum = MIN_SUPPORTED_LANDSCAPE_VERSION.split(".").map(Number);
const semver = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/;

function parseVersion(version: string | null | undefined) {
  const match = typeof version === "string" && semver.exec(version.trim());
  if (!match) return null;
  const prerelease = match[4];
  if (prerelease?.split(".").some((id) => /^0\d+$/.test(id))) return null;
  return { core: match.slice(1, 4).map(Number), prerelease };
}

export function evaluateRouterCompatibility(version?: string | null): RouterCompatibility {
  const parsed = parseVersion(version);
  if (!parsed) return "unknown";

  // The minimum is always a stable release. Build metadata never affects precedence.
  for (const [index, required] of minimum.entries()) {
    const current = parsed.core[index]!;
    if (current < required) return "outdated";
    if (current > required) return index < 2 ? "newer" : "supported";
  }
  return parsed.prerelease ? "outdated" : "supported";
}
