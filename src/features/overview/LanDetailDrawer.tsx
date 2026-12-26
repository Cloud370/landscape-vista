import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { TrafficPair } from "@/components/ui/metric-value";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import { formatNumber } from "@/lib/utils";

export function LanDetailDrawer({ port, onClose }: {
  port: OverviewSnapshot["lan"]["ports"][number];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dhcp = port.dhcp;

  return (
    <ResponsiveDrawer open title={port.ifaceName} subtitle={t("overview.lan.title")}
      onOpenChange={(open) => { if (!open) onClose(); }} closeLabel={t("overview.deviceDrawer.close")}
      footer={
        <Button asChild variant="primary" size="sm" className="ml-auto flex w-fit">
          <Link to={`/network/topology?${new URLSearchParams({ iface: port.ifaceName })}`}>
            {t("overview.topology.openTopology")}
          </Link>
        </Button>
      }>
      <dl className="divide-y divide-hairline">
        <KeyValueRow label={t("overview.lan.active")}>{formatNumber(port.online)}</KeyValueRow>
        <KeyValueRow label={t("overview.lan.discovered")}>{formatNumber(port.discovered)}</KeyValueRow>
        <KeyValueRow label={t("overview.lan.dhcp")}>
          {t(dhcp === "running" ? "status.running" : dhcp === "disabled" ? "status.disabled"
            : dhcp === "stopped" ? "status.stopped" : "status.unknown")}
        </KeyValueRow>
        <KeyValueRow label={t("overview.deviceDrawer.liveSpeed")}>
          {port.downloadBps === null && port.uploadBps === null ? t("overview.lan.noRates")
            : <TrafficPair download={port.downloadBps} upload={port.uploadBps} />}
        </KeyValueRow>
      </dl>
    </ResponsiveDrawer>
  );
}
