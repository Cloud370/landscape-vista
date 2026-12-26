import type { OverviewSnapshot, WanLinkSummary } from "@/lib/domain/overview";

type LanPort = OverviewSnapshot["lan"]["ports"][number];
type RateReading = Pick<WanLinkSummary, "downloadBps" | "uploadBps">;

export const ROW_HEIGHT = 54;
const ROW_GAP = 8;
export const ROW_STRIDE = ROW_HEIGHT + ROW_GAP;

const DESKTOP_SIDE_LIMIT = 4;
const STACKED_SIDE_LIMIT = 2;

function activity(link: RateReading) {
  if (link.downloadBps === null && link.uploadBps === null) return -1;
  return (link.downloadBps ?? 0) + (link.uploadBps ?? 0);
}

function wanPriority(link: WanLinkSummary) {
  if (link.state === "offline") return 0;
  if (link.state === "degraded") return 1;
  if (link.state === "stale") return 2;
  return 3;
}

export function measureTopologyRows(count: number) {
  return count * ROW_HEIGHT + Math.max(0, count - 1) * ROW_GAP;
}

export function selectTopologyRows(
  wanLinks: readonly WanLinkSummary[],
  lanPorts: readonly LanPort[],
  stacked: boolean,
) {
  const wans = wanLinks.filter((link) => link.state !== "unconfigured");
  const lans = lanPorts.filter((port) => Boolean(port.ifaceName));
  const limit = stacked ? STACKED_SIDE_LIMIT : DESKTOP_SIDE_LIMIT;

  const visibleWans = wans.sort((a, b) =>
    wanPriority(a) - wanPriority(b)
    || activity(b) - activity(a)
    || Number(b.role === "primary" || b.defaultRoute === true)
      - Number(a.role === "primary" || a.defaultRoute === true)
    || a.id.localeCompare(b.id),
  ).slice(0, limit);

  // A stopped DHCP service is actionable. Disabled or unknown service states do not imply a fault.
  const visibleLans = lans.sort((a, b) =>
    Number(b.dhcp === "stopped") - Number(a.dhcp === "stopped")
    || activity(b) - activity(a)
    || b.online - a.online
    || a.ifaceName.localeCompare(b.ifaceName),
  ).slice(0, limit);

  return {
    wans,
    lans,
    visibleWans,
    visibleLans,
    hiddenCount: wans.length + lans.length - visibleWans.length - visibleLans.length,
  };
}
