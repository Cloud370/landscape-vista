import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { OverviewSnapshot, TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import {
  buildWatershedModel,
  computeWatershedGeometry,
  nodeMetric,
  type TrafficUnitMode,
  type WatershedModel,
} from "@/lib/domain/watershed";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { formatFlowLabel } from "./useOverviewMotion";
import { WatershedDesktopCanvas } from "./watershed/WatershedDesktopCanvas";
import { WatershedMobileList } from "./watershed/WatershedMobileList";
import {
  computeActiveGraph,
  type FocusTarget,
  type WatershedFilter,
} from "./watershed/watershed-shared";

export type { FocusTarget, WatershedFilter };

interface WatershedFlowProps {
  data: OverviewSnapshot;
  model?: WatershedModel;
  selectedFilter?: WatershedFilter | null;
  externalFocus?: FocusTarget | null;
  onToggleFilter?: (filter: WatershedFilter | null) => void;
  onExpandIdleExits?: () => void;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, flowId?: number) => void;
  onConfigureNetwork: () => void;
}

export function WatershedFlow({
  data,
  model: externalModel,
  selectedFilter = null,
  externalFocus = null,
  onToggleFilter,
  onExpandIdleExits,
  onSelectDevice,
  onSelectWan,
  onTraceRoute,
  onConfigureNetwork,
}: WatershedFlowProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [localExpandIdleExits, setLocalExpandIdleExits] = useState(false);

  const fallbackModel = useMemo(
    () => (externalModel
      ? null
      : buildWatershedModel(data, { maxDevices: 6, maxRoutes: 6, maxIdleExits: localExpandIdleExits ? 99 : 2 })),
    [data, externalModel, localExpandIdleExits],
  );
  const model = externalModel ?? fallbackModel!;
  const unitMode: TrafficUnitMode = model.unitMode ?? "bps";
  const totalMetricValue = model.totalFlowValue ?? model.totalFlowBps;

  const geo = useMemo(() => computeWatershedGeometry(model), [model]);
  const active = useMemo(() => {
    const effectiveFocus: FocusTarget | null = focus
      ?? externalFocus
      ?? (selectedFilter ? { kind: selectedFilter.kind, id: selectedFilter.id } : null);
    return computeActiveGraph(model, effectiveFocus);
  }, [model, focus, externalFocus, selectedFilter]);

  const routeById = useMemo(() => new Map(model.routes.map((r) => [r.id, r])), [model.routes]);
  const exitById = useMemo(() => new Map(model.exits.map((e) => [e.id, e])), [model.exits]);
  const deviceById = useMemo(() => new Map(model.devices.map((d) => [d.id, d])), [model.devices]);

  const exitAnchorColor = useMemo(() => {
    const map = new Map<string, { color: string; hasIncoming: boolean }>();
    const bestVal = new Map<string, number>();
    for (const edge of model.exitEdges) {
      const route = routeById.get(edge.routeId);
      const val = route ? nodeMetric(route) : 0;
      const prev = bestVal.get(edge.exitId) ?? -1;
      if (val >= prev) {
        bestVal.set(edge.exitId, val);
        map.set(edge.exitId, {
          color: FLOW_COLOR_CSS[route?.colorKey ?? "slate"],
          hasIncoming: true,
        });
      }
    }
    return map;
  }, [model.exitEdges, routeById]);

  const wanGuideFacts = useMemo(() => {
    const primary = data.wanLinks.find((l) => l.state !== "unconfigured");
    if (!primary) return [];
    return [
      { label: t("overview.linkName"), value: primary.name },
      { label: t("overview.wanDrawer.session"), kind: "tags" as const, chips: [
        { text: primary.session.kind }, { text: primary.ifaceName },
      ] },
      { label: t("overview.wanDrawer.iface"), value: primary.session.physicalIface },
      { label: t("overview.probeLabel"), value: t(`status.${primary.services.healthCheck}`) },
    ];
  }, [data.wanLinks, t]);

  const flowGuideFacts = useMemo(() => {
    const topRoute = [...model.routes].sort((a, b) => nodeMetric(b) - nodeMetric(a))[0];
    return [
      { label: t("overview.routeDist.routes"), value: data.kpis.activeFlowsCount ?? model.routes.length },
      { label: t("overview.routeDist.rules"), value: data.kpis.matchedRulesCount ?? "--" },
      { label: t("overview.routeDist.topRoute"), value: topRoute ? formatFlowLabel(t, topRoute) : "--" },
      { label: t("overview.routeDist.scope"), value: t(data.capture ? "overview.capture.flowScope" : "overview.routeDist.scopeValue") },
    ];
  }, [data.capture, data.kpis.activeFlowsCount, data.kpis.matchedRulesCount, model.routes, t]);

  const isEmpty = model.mode !== "active";
  const keepRightTopology = model.routes.length > 0 || model.exits.length > 0;
  const scopeNote = unitMode === "bytes"
    ? t("overview.watershed.historyExitScopeNote")
    : t("overview.watershed.sampleNote");

  const emptyTitleKey = model.mode === "metricsOff"
    ? "overview.watershed.metricsOffTitle"
    : unitMode === "bytes"
      ? "overview.watershed.historyZeroTitle"
      : "overview.watershed.zeroTitle";
  const emptyDescKey = model.mode === "metricsOff"
    ? "overview.watershed.metricsOffDesc"
    : unitMode === "bytes"
      ? "overview.watershed.historyZeroDesc"
      : "overview.watershed.zeroDesc";

  const handleExpandIdle = () => {
    if (onExpandIdleExits) onExpandIdleExits();
    else setLocalExpandIdleExits(true);
  };

  return (
    <div className="mt-2.5">
      {isDesktop ? (
        <WatershedDesktopCanvas
          data={data}
          model={model}
          geo={geo}
          active={active}
          unitMode={unitMode}
          totalMetricValue={totalMetricValue}
          isEmpty={isEmpty}
          keepRightTopology={keepRightTopology}
          emptyTitleKey={emptyTitleKey}
          emptyDescKey={emptyDescKey}
          scopeNote={scopeNote}
          flowGuideFacts={flowGuideFacts}
          wanGuideFacts={wanGuideFacts}
          routeById={routeById}
          exitById={exitById}
          exitAnchorColor={exitAnchorColor}
          selectedFilter={selectedFilter}
          onFocusChange={setFocus}
          onToggleFilter={onToggleFilter}
          onExpandIdleExits={handleExpandIdle}
          onSelectDevice={onSelectDevice}
          onSelectWan={onSelectWan}
          onTraceRoute={onTraceRoute}
          onConfigureNetwork={onConfigureNetwork}
        />
      ) : (
        <WatershedMobileList
          data={data}
          model={model}
          unitMode={unitMode}
          totalMetricValue={totalMetricValue}
          isEmpty={isEmpty}
          emptyTitleKey={emptyTitleKey}
          emptyDescKey={emptyDescKey}
          scopeNote={scopeNote}
          flowGuideFacts={flowGuideFacts}
          wanGuideFacts={wanGuideFacts}
          deviceById={deviceById}
          exitById={exitById}
          onExpandIdleExits={handleExpandIdle}
          onSelectDevice={onSelectDevice}
          onSelectWan={onSelectWan}
        />
      )}

      {model.isOnboardingSingleRoute && !isEmpty ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3 text-xs">
          <p className="min-w-0 text-muted">{t("overview.watershed.onboardingNote")}</p>
          <Button variant="primary" size="xs" onClick={onConfigureNetwork}>
            {t("overview.configureNetwork")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
