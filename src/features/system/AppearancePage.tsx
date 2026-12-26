import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Eye,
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
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar } from "@/components/ui/meter-bar";
import { MetricValue, TrafficPair } from "@/components/ui/metric-value";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { useToast } from "@/components/ui/toast";
import {
  AppearanceSliders,
  CustomColorEditor,
  LanguageSwitch,
  PaletteGrid,
} from "@/features/appearance/AppearanceControls";
import { setAppLocale } from "@/i18n";
import { defaults, updateAppearance, useAppearance } from "@/lib/theme";

function AppearancePreviewCard() {
  const { t } = useTranslation();
  const { opacity, contrast } = useAppearance();
  const [sampleTab, setSampleTab] = useState<"live" | "history">("live");
  const isLive = sampleTab === "live";
  const sampleDownload = isLive ? 684_000_000 : 1_180_000_000_000;
  const sampleUpload = isLive ? 158_600_000 : 300_000_000_000;

  return (
    <Card padding="none" data-slot="appearance-preview">
      <CardHeader actions={<LanguageSwitch size="sm" />}>
        <CardTitle icon={Eye}>{t("appearanceStudio.previewTitle")}</CardTitle>
      </CardHeader>

      <div className="divide-y divide-hairline text-[13px]">
        <div className="space-y-2.5 p-4">
          <p className="hidden text-xs text-muted lg:block">{t("appearanceStudio.previewSubtitle")}</p>
          <p className="hidden text-xs font-medium text-muted lg:block">{t("appearanceStudio.previewBadges")}</p>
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
              value={isLive ? "842.6" : "1.48"}
              unit={isLive ? "Mbps" : "TB"}
              size="xl"
              weight="semibold"
            />
            <TrafficPair
              download={sampleDownload}
              upload={sampleUpload}
              unitMode={isLive ? "bps" : "bytes"}
            />
          </div>
          <MeterBar
            size="md"
            gap="hairline"
            segments={[
              { tone: "download", value: sampleDownload },
              { tone: "upload", value: sampleUpload },
            ]}
          />
        </div>

        <div className="hidden space-y-2 p-4 lg:block">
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

        <div className="hidden space-y-3 p-4 lg:block">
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

export function AppearancePage() {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const theme = useAppearance();
  const overrideCount = Object.keys(theme[theme.mode]).length;
  const [colorRevision, setColorRevision] = useState(0);

  function resetAll() {
    updateAppearance(defaults);
    setColorRevision((current) => current + 1);
    notify(t("appearanceStudio.resetDone"), "success");
  }

  return (
    <SectionPage>
      <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr] lg:items-start">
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
              <CardTitle icon={Palette}>
                <GuideHoverCard
                  topic="appearanceStudio"
                  facts={[
                    { label: t("appearanceStudio.mode"), value: t(`appearance.${theme.mode}`) },
                    { label: t("appearanceStudio.presetsTitle"), value: t(theme.custom ? "appearance.custom" : "appearance.presets") },
                    ...(overrideCount > 0 ? [{ label: t("appearanceStudio.customTitle"), value: String(overrideCount) }] : []),
                  ]}
                >
                  {t("appearanceStudio.basicsTitle")}
                </GuideHoverCard>
              </CardTitle>
            </CardHeader>
            <div className="grid items-start gap-4 p-4 sm:grid-cols-2 sm:p-5">
              <div className="grid min-w-0 gap-1.5">
                <span className="text-[13px] font-medium">{t("appearanceStudio.language")}</span>
                <SegmentedControl
                  variant="field"
                  value={i18n.language === "zh-CN" ? "zh-CN" : "en-US"}
                  ariaLabel={t("appearanceStudio.language")}
                  options={[
                    { value: "zh-CN", label: t("appearanceStudio.languageZh") },
                    { value: "en-US", label: t("appearanceStudio.languageEn") },
                  ]}
                  onChange={(locale: "zh-CN" | "en-US") => setAppLocale(locale)}
                />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <span className="text-[13px] font-medium">{t("appearanceStudio.mode")}</span>
                <SegmentedControl
                  variant="field"
                  value={theme.mode}
                  ariaLabel={t("appearance.mode")}
                  options={[
                    { value: "light", label: t("appearance.light") },
                    { value: "dark", label: t("appearance.dark") },
                  ]}
                  onChange={(mode: "light" | "dark") => updateAppearance({ mode })}
                />
              </div>
            </div>
          </Card>

          <Card padding="none" data-slot="appearance-presets">
            <CardHeader>
              <CardTitle icon={SwatchBook}>{t("appearanceStudio.presetsTitle")}</CardTitle>
            </CardHeader>
            <div className="space-y-3 p-4 sm:p-5">
              <p className="text-xs leading-5 text-muted">{t("appearanceStudio.presetsHint")}</p>
              <PaletteGrid layout="studio" />
            </div>
          </Card>

          <Card padding="none" data-slot="appearance-effects">
            <CardHeader>
              <CardTitle icon={SlidersHorizontal}>{t("appearanceStudio.effectsTitle")}</CardTitle>
            </CardHeader>
            <div className="space-y-2 p-4 sm:p-5">
              <p className="text-xs leading-5 text-muted">{t("appearanceStudio.effectsHint")}</p>
              <AppearanceSliders layout="studio" />
            </div>
          </Card>
        </div>

        <div className="min-w-0 lg:sticky lg:top-[calc(var(--workspace-content-top)+1rem)] lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <AppearancePreviewCard />
        </div>

        <Card padding="none" data-slot="appearance-custom-colors">
          <CardHeader
            actions={overrideCount > 0 ? (
              <Badge variant="accent">
                {t("appearanceStudio.overrideCount", { count: overrideCount })}
              </Badge>
            ) : undefined}
          >
            <CardTitle icon={Paintbrush}>
              <GuideHoverCard
                topic="appearanceStudio"
                facts={[
                  { label: t("appearanceStudio.mode"), value: t(`appearance.${theme.mode}`) },
                  { label: t("appearanceStudio.customTitle"), value: String(overrideCount) },
                ]}
              >
                {t("appearanceStudio.customTitle")}
              </GuideHoverCard>
            </CardTitle>
          </CardHeader>
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted">{t("appearanceStudio.customHint")}</p>
            <div className="sm:max-w-xs">
              <SegmentedControl
                variant="field"
                value={theme.custom ? "custom" : "presets"}
                ariaLabel={t("appearanceStudio.customToggle")}
                options={[
                  { value: "presets", label: t("appearance.presets") },
                  { value: "custom", label: t("appearance.custom") },
                ]}
                onChange={(next) => updateAppearance({ custom: next === "custom" })}
              />
            </div>
            <CustomColorEditor key={`${theme.mode}:${colorRevision}`} layout="studio" />
          </div>
        </Card>
      </div>
    </SectionPage>
  );
}
