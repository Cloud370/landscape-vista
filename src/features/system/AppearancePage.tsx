import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Eye,
  Languages,
  Palette,
  Paintbrush,
  RotateCcw,
  SlidersHorizontal,
  SwatchBook,
} from "lucide-react";
import { SectionPage } from "@/components/layout/SectionSubNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { MeterBar } from "@/components/ui/meter-bar";
import { MetricValue, TrafficPair } from "@/components/ui/metric-value";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { useToast } from "@/components/ui/toast";
import {
  AppearanceSliders,
  CustomColorEditor,
  LanguageSwitch,
  ModeSwitch,
  PaletteGrid,
} from "@/features/appearance/AppearanceControls";
import { setAppLocale } from "@/i18n";
import { defaults, updateAppearance, useAppearance } from "@/lib/theme";
import type { VistaSectionMeta } from "@/router/routes";

function AppearancePreviewCard() {
  const { i18n, t } = useTranslation();
  const { opacity, contrast } = useAppearance();
  const [sampleTab, setSampleTab] = useState<"live" | "history">("live");
  const isZh = i18n.language === "zh-CN";

  return (
    <Card padding="none" data-slot="appearance-preview">
      <CardHeader
        actions={
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setAppLocale(isZh ? "en-US" : "zh-CN")}
          >
            <Languages className="size-3.5" strokeWidth={1.6} />
            {t("appearanceStudio.previewQuickLang")}
          </Button>
        }
      >
        <CardTitle icon={Eye}>{t("appearanceStudio.previewTitle")}</CardTitle>
      </CardHeader>

      <div className="divide-y divide-hairline text-[13px]">
        <div className="space-y-2.5 p-4">
          <p className="text-xs text-muted">{t("appearanceStudio.previewSubtitle")}</p>
          <p className="text-xs font-medium text-hint">{t("appearanceStudio.previewBadges")}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="healthy" dot>{t("status.online")}</Badge>
            <Badge variant="warn" dot>{t("status.degraded")}</Badge>
            <Badge variant="danger" dot>{t("status.offline")}</Badge>
            <Badge variant="accent">{t("appearanceStudio.previewAccentTag")}</Badge>
          </div>
        </div>

        <div className="space-y-2.5 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">
              {t("appearanceStudio.previewThroughput")}
            </span>
            <span className="inline-flex items-center gap-2 text-xs text-hint">
              <StatusDot tone="download" size="sm" />
              <StatusDot tone="upload" size="sm" />
              <StatusDot tone="latency" size="sm" />
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <MetricValue
              value={sampleTab === "live" ? "842.6" : "1.48"}
              unit={sampleTab === "live" ? "Mbps" : "TB"}
              size="xl"
              weight="semibold"
            />
            <TrafficPair
              download={sampleTab === "live" ? 684_000_000 : 1_180_000_000_000}
              upload={sampleTab === "live" ? 158_600_000 : 300_000_000_000}
              unitMode={sampleTab === "live" ? "bps" : "bytes"}
            />
          </div>
          <MeterBar
            size="md"
            gap="hairline"
            segments={
              sampleTab === "live"
                ? [
                    { tone: "download", value: 78 },
                    { tone: "upload", value: 22 },
                  ]
                : [
                    { tone: "download", value: 80 },
                    { tone: "upload", value: 20 },
                  ]
            }
          />
        </div>

        <div className="space-y-2 p-4">
          <p className="text-xs font-medium text-muted">{t("appearanceStudio.previewGlass")}</p>
          <div className="relative overflow-hidden rounded-control border border-hairline bg-canvas p-3">
            <div aria-hidden="true" className="vista-graticule pointer-events-none absolute inset-0" />
            <div className="relative rounded-card border border-hairline glass-surface p-3 shadow-float">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  {t("appearanceStudio.previewGlassTitle")}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-accent">
                  <StatusDot tone="healthy" size="sm" />
                  {t("status.running")}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted tabular-nums">
                {t("appearanceStudio.previewGlassMeta", { opacity, contrast })}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">
              {t("appearanceStudio.previewControls")}
            </span>
            <SegmentedControl
              size="xs"
              value={sampleTab}
              ariaLabel={t("appearanceStudio.previewSwitchLabel")}
              options={[
                { value: "live", label: t("appearanceStudio.previewTabLive") },
                { value: "history", label: t("appearanceStudio.previewTabHistory") },
              ]}
              onChange={(next: "live" | "history") => setSampleTab(next)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="xs" variant="primary">
              {t("appearanceStudio.previewPrimary")}
            </Button>
            <Button type="button" size="xs" variant="secondary">
              {t("appearanceStudio.previewSecondary")}
            </Button>
            <Button type="button" size="xs" variant="subtle">
              {t("appearanceStudio.previewSubtle")}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function AppearancePage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const theme = useAppearance();
  const overrideCount = Object.keys(theme[theme.mode]).length;

  function resetAll() {
    updateAppearance(defaults);
    notify(t("appearanceStudio.resetDone"), "success");
  }

  return (
    <SectionPage section={section}>
      <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
        <div className="grid min-w-0 gap-3 sm:gap-4">
          <Card padding="none" data-slot="appearance-basics">
            <CardHeader
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-action="reset-appearance"
                  onClick={resetAll}
                >
                  <RotateCcw className="size-3.5" strokeWidth={1.6} />
                  {t("appearanceStudio.resetAll")}
                </Button>
              }
            >
              <CardTitle icon={Palette}>{t("appearanceStudio.basicsTitle")}</CardTitle>
            </CardHeader>
            <div className="divide-y divide-hairline px-4 text-[13px] sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                <span className="font-medium">{t("appearanceStudio.language")}</span>
                <LanguageSwitch size="sm" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                <span className="font-medium">{t("appearanceStudio.mode")}</span>
                <ModeSwitch size="sm" />
              </div>
            </div>
          </Card>

          <Card padding="none" data-slot="appearance-presets">
            <CardHeader>
              <CardTitle icon={SwatchBook}>{t("appearanceStudio.presetsTitle")}</CardTitle>
            </CardHeader>
            <div className="space-y-3 p-4 sm:p-6">
              <p className="text-xs leading-5 text-muted">{t("appearanceStudio.presetsHint")}</p>
              <PaletteGrid layout="studio" />
            </div>
          </Card>

          <Card padding="none" data-slot="appearance-effects">
            <CardHeader>
              <CardTitle icon={SlidersHorizontal}>{t("appearanceStudio.effectsTitle")}</CardTitle>
            </CardHeader>
            <div className="space-y-2 p-4 sm:px-6 sm:py-5">
              <p className="text-xs leading-5 text-muted">{t("appearanceStudio.effectsHint")}</p>
              <AppearanceSliders layout="studio" />
            </div>
          </Card>

          <Card padding="none" data-slot="appearance-custom-colors">
            <CardHeader
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  {overrideCount > 0 ? (
                    <Badge variant="accent">
                      {t("appearanceStudio.overrideCount", { count: overrideCount })}
                    </Badge>
                  ) : null}
                  <SegmentedControl
                    size="xs"
                    value={theme.custom ? "custom" : "presets"}
                    ariaLabel={t("appearanceStudio.customToggle")}
                    options={[
                      { value: "presets", label: t("appearance.presets") },
                      { value: "custom", label: t("appearance.custom") },
                    ]}
                    onChange={(next) => updateAppearance({ custom: next === "custom" })}
                  />
                </div>
              }
            >
              <CardTitle icon={Paintbrush}>{t("appearanceStudio.customTitle")}</CardTitle>
            </CardHeader>
            <div className="space-y-3 p-4 sm:p-6">
              <p className="text-xs leading-5 text-muted">{t("appearanceStudio.customHint")}</p>
              <CustomColorEditor key={theme.mode} layout="studio" />
            </div>
          </Card>
        </div>

        <div className="min-w-0 lg:sticky lg:top-[calc(var(--workspace-top)+1rem)]">
          <AppearancePreviewCard />
        </div>
      </div>
    </SectionPage>
  );
}
