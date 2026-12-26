import { useEffect, useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FormError, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SwitchRow } from "@/components/ui/switch";
import { SelectMenu } from "@/components/ui/select-menu";
import { SourceChip } from "./DnsBadges";
import { type DnsSourceText, type DnsRuleSource } from "./dns-workbench-model";

type SourceKind = "config" | "geo_key";
type DomainMatchKind = "domain" | "full" | "plain" | "regex";

interface DnsSourceBuilderProps {
  sources: readonly DnsRuleSource[];
  emptyHintKey: "networkDns.sourceBuilder.emptyRuleHint" | "networkDns.sourceBuilder.emptyRedirectHint";
  error?: string;
  pendingError?: "domain" | "geo" | null;
  text: DnsSourceText;
  onTextChange: (next: DnsSourceText) => void;
  disabled?: boolean;
  onChange: (next: DnsRuleSource[]) => void;
}

export function DnsSourceBuilder({
  sources,
  emptyHintKey,
  error,
  pendingError,
  text,
  onTextChange,
  disabled = false,
  onChange,
}: DnsSourceBuilderProps) {
  const { t } = useTranslation();
  const baseId = useId();
  const [kind, setKind] = useState<SourceKind>("config");
  const [matchType, setMatchType] = useState<DomainMatchKind>("domain");
  const { domain: domainValue, geoName, geoKey, geoAttr } = text;
  const errorId = `${baseId}-pending-error`;
  const shownKind = pendingError ? (pendingError === "domain" ? "config" : "geo_key") : kind;
  const [geoInverse, setGeoInverse] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingError) return;
    const id = pendingError === "domain" ? "domain" : geoKey.trim() ? "geo-key" : geoAttr.trim() ? "geo-attr" : "geo-name";
    document.getElementById(`${baseId}-${id}`)?.focus();
  }, [baseId, geoAttr, geoKey, pendingError]);

  const kindOptions = useMemo<SegmentedOption<SourceKind>[]>(
    () => [
      { value: "config", label: t("networkDns.sourceBuilder.kindDomain") },
      { value: "geo_key", label: t("networkDns.sourceBuilder.kindGeo") },
    ],
    [t],
  );

  const matchTypeOptions = useMemo(
    () => [
      { value: "domain" as const, label: t("networkDns.sourceBuilder.matchDomain") },
      { value: "full" as const, label: t("networkDns.sourceBuilder.matchFull") },
      { value: "plain" as const, label: t("networkDns.sourceBuilder.matchPlain") },
      { value: "regex" as const, label: t("networkDns.sourceBuilder.matchRegex") },
    ],
    [t],
  );

  const handleAdd = () => {
    setLocalError(null);
    if (shownKind === "config") {
      const value = domainValue.trim();
      if (!value) {
        setLocalError(t("networkDns.sourceBuilder.incompleteDomain"));
        return;
      }
      onChange([...sources, { t: "config", match_type: matchType, value }]);
      onTextChange({ ...text, domain: "" });
      return;
    }

    const name = geoName.trim();
    const key = geoKey.trim();
    if (!name || !key) {
      setLocalError(t("networkDns.sourceBuilder.incompleteGeo"));
      return;
    }
    const attr = geoAttr.trim();
    onChange([
      ...sources,
      {
        t: "geo_key",
        name,
        key,
        attribute_key: attr ? attr : null,
        inverse: geoInverse,
      },
    ]);
    onTextChange({ ...text, geoName: name, lastGeoName: name, geoKey: "", geoAttr: "" });
    setGeoInverse(false);
  };

  function updateText(key: keyof DnsSourceText, value: string) {
    setKind(shownKind);
    onTextChange({ ...text, [key]: value });
  }

  const handleRemove = (index: number) => {
    onChange(sources.filter((_, idx) => idx !== index));
  };

  return (
    <div data-slot="dns-source-builder" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-ink">
          {t("networkDns.sourceBuilder.title")}
        </span>
        <SegmentedControl
          variant="field"
          options={kindOptions}
          value={shownKind}
          onChange={(next) => {
            setKind(next);
            if (pendingError) onTextChange(text);
            setLocalError(null);
          }}
          ariaLabel={t("networkDns.sourceBuilder.title")}
          disabled={disabled}
        />
      </div>

      {/* Current sources list */}
      {sources.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-control border border-hairline bg-surface-subtle/35 p-2.5">
          {sources.map((src, idx) => (
            <span
              key={idx}
              className="inline-flex max-w-full items-center gap-1 rounded-badge bg-surface pr-1"
            >
              <SourceChip source={src} />
              <button
                type="button"
                disabled={disabled}
                aria-label={t("networkDns.sourceBuilder.removeSource")}
                onClick={() => handleRemove(idx)}
                className="grid size-4 shrink-0 cursor-pointer place-items-center rounded-badge text-hint transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
              >
                <X className="size-3" strokeWidth={2} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p data-slot="dns-source-scope" className="text-xs text-muted">
          {t(emptyHintKey)}
        </p>
      )}

      {pendingError ? <FormError id={errorId}>{t("networkDns.errors.pendingSource")}</FormError> : null}

      {/* Composer */}
      <div className="space-y-2 rounded-control border border-hairline bg-surface-subtle/25 p-3">
        {shownKind === "config" ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-32 shrink-0">
              <SelectMenu
                variant="field"
                label={t("networkDns.sourceBuilder.matchTypeLabel")}
                value={matchType}
                options={matchTypeOptions}
                onChange={setMatchType}
                disabled={disabled}
              />
            </div>
            <div className="min-w-[11rem] flex-1">
              <Input
                id={`${baseId}-domain`}
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={disabled}
                value={domainValue}
                aria-label={t("networkDns.sourceBuilder.domainPlaceholder")}
                aria-invalid={pendingError === "domain"}
                aria-describedby={pendingError === "domain" ? errorId : undefined}
                onChange={(event) => {
                  updateText("domain", event.target.value);
                  if (localError) setLocalError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    handleAdd();
                  }
                }}
                placeholder={t("networkDns.sourceBuilder.domainPlaceholder")}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={disabled}
              onClick={handleAdd}
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkDns.sourceBuilder.addSource")}</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor={`${baseId}-geo-name`} className="text-xs text-muted">
                  {t("networkDns.sourceBuilder.geoNameLabel")}
                </label>
                <Input
                  id={`${baseId}-geo-name`}
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={disabled}
                  value={geoName}
                  aria-invalid={pendingError === "geo"}
                  aria-describedby={pendingError === "geo" ? errorId : undefined}
                  onChange={(event) => {
                    updateText("geoName", event.target.value);
                    if (localError) setLocalError(null);
                  }}
                  placeholder={t("networkDns.sourceBuilder.geoNamePlaceholder")}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${baseId}-geo-key`} className="text-xs text-muted">
                  {t("networkDns.sourceBuilder.geoKeyLabel")}
                </label>
                <Input
                  id={`${baseId}-geo-key`}
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={disabled}
                  value={geoKey}
                  aria-invalid={pendingError === "geo"}
                  aria-describedby={pendingError === "geo" ? errorId : undefined}
                  onChange={(event) => {
                    updateText("geoKey", event.target.value);
                    if (localError) setLocalError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleAdd();
                    }
                  }}
                  placeholder={t("networkDns.sourceBuilder.geoKeyPlaceholder")}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${baseId}-geo-attr`} className="text-xs text-muted">
                  {t("networkDns.sourceBuilder.geoAttrLabel")}
                </label>
                <Input
                  id={`${baseId}-geo-attr`}
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={disabled}
                  value={geoAttr}
                  aria-invalid={pendingError === "geo"}
                  aria-describedby={pendingError === "geo" ? errorId : undefined}
                  onChange={(event) => updateText("geoAttr", event.target.value)}
                  placeholder={t("networkDns.sourceBuilder.geoAttrPlaceholder")}
                />
              </div>
            </div>

            <SwitchRow
              label={t("networkDns.sourceBuilder.geoInverse")}
              checked={geoInverse}
              disabled={disabled}
              onChange={setGeoInverse}
            />
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={handleAdd}
              >
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkDns.sourceBuilder.addSource")}</span>
              </Button>
            </div>
          </div>
        )}
      </div>

      {localError ? <FormError>{localError}</FormError> : null}
      {error ? <FormError>{error}</FormError> : null}
    </div>
  );
}
