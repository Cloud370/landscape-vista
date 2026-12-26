import { useTranslation } from "react-i18next";
import { Database, ShieldCheck } from "lucide-react";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormField, Input } from "@/components/ui/input";
import { systemConfigSections } from "@/lib/api/system-config";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  dnsCacheDraftFromSnapshot,
  dohDraftFromSnapshot,
  isDnsCacheDraftDirty,
  isDohDraftDirty,
  validateAndBuildDnsCachePatch,
  validateAndBuildDohPatch,
} from "@/lib/domain/system-config-forms";
import {
  ConfigSectionCard,
  defaultPlaceholder,
  formatValidationIssue,
  useConfigSection,
} from "./SectionPrimitives";

export function DnsCacheCard() {
  const { t } = useTranslation();
  const section = useConfigSection({
    sectionKey: "dnsCache",
    fetch: systemConfigSections.dnsCache.fetch,
    save: systemConfigSections.dnsCache.save,
    getConfig: (snapshot) => snapshot.cache,
    fromSnapshot: dnsCacheDraftFromSnapshot,
    isDirty: isDnsCacheDraftDirty,
    validate: validateAndBuildDnsCachePatch,
  });

  const draft = section.draft;
  const errors = section.fieldErrors;

  return (
    <ConfigSectionCard
      slot="config-dns-cache"
      icon={Database}
      title={
        <GuideHoverCard
          topic="systemDnsCacheDoh"
          facts={[
            {
              label: t("general.dnsCache.capacity"),
              value: draft?.capacity.trim() || String(UPSTREAM_CONFIG_DEFAULTS.dnsCache.capacity),
            },
            {
              label: t("general.dnsCache.ttl"),
              value: `${draft?.ttl.trim() || UPSTREAM_CONFIG_DEFAULTS.dnsCache.ttl}s`,
            },
          ]}
        >
          {t("general.dnsCache.title")}
        </GuideHoverCard>
      }
      description={t("general.dnsCache.description")}
      isPending={section.query.isPending}
      isError={section.query.isError}
      hasData={Boolean(draft)}
      onRetryLoad={() => void section.query.refetch()}
      staleConflict={section.staleConflict}
      refreshFailed={section.refreshFailed}
      reloading={section.reloading}
      onReload={() => void section.reload()}
      cardError={section.cardError}
      dirty={section.dirty}
      saving={section.saving}
      locked={section.locked}
      onReset={section.reset}
      onSubmit={(e) => void section.submit(e)}
    >
      {draft ? (
        <>
          <p className="text-xs leading-5 text-muted">{t("general.dnsCache.hint")}</p>
          <FormField
            htmlFor="dns-cache-capacity"
            label={t("general.dnsCache.capacity")}
            error={formatValidationIssue(t, errors.capacity)}
          >
            <Input
              id="dns-cache-capacity"
              inputMode="numeric"
              disabled={section.locked}
              value={draft.capacity}
              placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.dnsCache.capacity)}
              aria-invalid={Boolean(errors.capacity)}
              aria-describedby={errors.capacity ? "dns-cache-capacity-error" : undefined}
              onChange={(e) => {
                const capacity = e.currentTarget.value;
                section.updateDraft((prev) => ({ ...prev, capacity }));
              }}
            />
          </FormField>

          <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
            <FormField
              htmlFor="dns-cache-ttl"
              label={t("general.dnsCache.ttl")}
              error={formatValidationIssue(t, errors.ttl)}
            >
              <Input
                id="dns-cache-ttl"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.ttl}
                placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.dnsCache.ttl)}
                aria-invalid={Boolean(errors.ttl)}
                aria-describedby={errors.ttl ? "dns-cache-ttl-error" : undefined}
                onChange={(e) => {
                  const ttl = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, ttl }));
                }}
              />
            </FormField>

            <FormField
              htmlFor="dns-cache-negative-ttl"
              label={t("general.dnsCache.negativeTtl")}
              error={formatValidationIssue(t, errors.negativeTtl)}
            >
              <Input
                id="dns-cache-negative-ttl"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.negativeTtl}
                placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.dnsCache.negativeTtl)}
                aria-invalid={Boolean(errors.negativeTtl)}
                aria-describedby={errors.negativeTtl ? "dns-cache-negative-ttl-error" : undefined}
                onChange={(e) => {
                  const negativeTtl = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, negativeTtl }));
                }}
              />
            </FormField>
          </div>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}

export function DohConfigCard() {
  const { t } = useTranslation();
  const section = useConfigSection({
    sectionKey: "doh",
    fetch: systemConfigSections.doh.fetch,
    save: systemConfigSections.doh.save,
    getConfig: (snapshot) => snapshot.doh,
    fromSnapshot: dohDraftFromSnapshot,
    isDirty: isDohDraftDirty,
    validate: validateAndBuildDohPatch,
  });

  const draft = section.draft;
  const errors = section.fieldErrors;
  const previewPortRaw = draft?.listenPort.trim() ?? "";
  const effectivePreviewPort =
    previewPortRaw && /^\d+$/.test(previewPortRaw)
      ? Number(previewPortRaw)
      : UPSTREAM_CONFIG_DEFAULTS.doh.listenPort;
  const effectivePreviewPath =
    draft?.httpEndpoint.trim() || UPSTREAM_CONFIG_DEFAULTS.doh.httpEndpoint;
  const endpointPreview =
    effectivePreviewPort === 0
      ? t("general.posture.dohAutoEndpoint", { endpoint: effectivePreviewPath })
      : `:${effectivePreviewPort}${effectivePreviewPath}`;

  return (
    <ConfigSectionCard
      slot="config-doh"
      icon={ShieldCheck}
      title={
        <GuideHoverCard
          topic="systemDnsCacheDoh"
          facts={[
            { label: t("general.doh.endpointPreview"), value: endpointPreview },
          ]}
        >
          {t("general.doh.title")}
        </GuideHoverCard>
      }
      description={t("general.doh.description")}
      isPending={section.query.isPending}
      isError={section.query.isError}
      hasData={Boolean(draft)}
      onRetryLoad={() => void section.query.refetch()}
      staleConflict={section.staleConflict}
      refreshFailed={section.refreshFailed}
      reloading={section.reloading}
      onReload={() => void section.reload()}
      cardError={section.cardError}
      dirty={section.dirty}
      saving={section.saving}
      locked={section.locked}
      onReset={section.reset}
      onSubmit={(e) => void section.submit(e)}
    >
      {draft ? (
        <>
          <FormField
            htmlFor="doh-listen-port"
            label={t("general.doh.listenPort")}
            error={formatValidationIssue(t, errors.listenPort)}
          >
            <Input
              id="doh-listen-port"
              inputMode="numeric"
              disabled={section.locked}
              value={draft.listenPort}
              placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.doh.listenPort)}
              aria-invalid={Boolean(errors.listenPort)}
              aria-describedby={errors.listenPort ? "doh-listen-port-error" : "doh-listen-port-hint"}
              onChange={(e) => {
                const listenPort = e.currentTarget.value;
                section.updateDraft((prev) => ({ ...prev, listenPort }));
              }}
            />
            <p id="doh-listen-port-hint" className="text-xs text-muted">
              {t("general.doh.listenPortHint")}
            </p>
          </FormField>

          <FormField
            htmlFor="doh-http-endpoint"
            label={t("general.doh.endpoint")}
            error={formatValidationIssue(t, errors.httpEndpoint)}
          >
            <Input
              id="doh-http-endpoint"
              spellCheck={false}
              disabled={section.locked}
              value={draft.httpEndpoint}
              placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.doh.httpEndpoint)}
              aria-invalid={Boolean(errors.httpEndpoint)}
              aria-describedby={errors.httpEndpoint ? "doh-http-endpoint-error" : undefined}
              onChange={(e) => {
                const httpEndpoint = e.currentTarget.value;
                section.updateDraft((prev) => ({ ...prev, httpEndpoint }));
              }}
            />
          </FormField>

          <div className="flex items-center justify-between gap-2 rounded-control border border-hairline bg-surface-subtle/55 px-2.5 py-1.5 text-xs">
            <span className="shrink-0 text-muted">{t("general.doh.endpointPreview")}</span>
            <span className="truncate font-mono font-medium text-ink tabular-nums">
              {endpointPreview}
            </span>
          </div>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}
