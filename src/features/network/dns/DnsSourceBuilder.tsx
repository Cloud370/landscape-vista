import { useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FormError, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { SourceChip } from "./DnsBadges";
import type { DnsRuleSource } from "./dns-workbench-model";

type SourceKind = "config" | "geo_key";
type DomainMatchKind = "domain" | "full" | "plain" | "regex";

interface DnsSourceBuilderProps {
  sources: readonly DnsRuleSource[];
  emptyHintKey: "networkDns.sourceBuilder.emptyRuleHint" | "networkDns.sourceBuilder.emptyRedirectHint";
  error?: string;
  disabled?: boolean;
  onChange: (next: DnsRuleSource[]) => void;
}

export function DnsSourceBuilder({
  sources,
  emptyHintKey,
  error,
  disabled = false,
  onChange,
}: DnsSourceBuilderProps) {
  const { t } = useTranslation();
  const baseId = useId();
  const [kind, setKind] = useState<SourceKind>("config");
  const [matchType, setMatchType] = useState<DomainMatchKind>("domain");
  const [domainValue, setDomainValue] = useState("");
  const [geoName, setGeoName] = useState("geosite.dat");
  const [geoKey, setGeoKey] = useState("");
  const [geoAttr, setGeoAttr] = useState("");
  const [geoInverse, setGeoInverse] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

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
    if (kind === "config") {
      const value = domainValue.trim();
      if (!value) {
        setLocalError(t("networkDns.sourceBuilder.incompleteDomain"));
        return;
      }
      onChange([...sources, { t: "config", match_type: matchType, value }]);
      setDomainValue("");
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
    setGeoKey("");
    setGeoAttr("");
    setGeoInverse(false);
  };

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
          options={kindOptions}
          value={kind}
          onChange={(next) => {
            setKind(next);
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
        <p className="rounded-control border border-dashed border-hairline px-3 py-2 text-xs text-muted">
          {t(emptyHintKey)}
        </p>
      )}

      {/* Composer */}
      <div className="space-y-2 rounded-control border border-hairline bg-surface-subtle/25 p-3">
        {kind === "config" ? (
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
                onChange={(event) => {
                  setDomainValue(event.target.value);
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
                  onChange={(event) => {
                    setGeoName(event.target.value);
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
                  onChange={(event) => {
                    setGeoKey(event.target.value);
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
                  onChange={(event) => setGeoAttr(event.target.value)}
                  placeholder={t("networkDns.sourceBuilder.geoAttrPlaceholder")}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={geoInverse}
                  onChange={(event) => setGeoInverse(event.target.checked)}
                  className="size-3.5 rounded accent-accent"
                />
                <span>{t("networkDns.sourceBuilder.geoInverse")}</span>
              </label>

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
