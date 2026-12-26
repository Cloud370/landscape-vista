import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import {
  fetchGeoIpDetail,
  fetchGeoSiteAttributes,
  fetchGeoSiteDetail,
  searchGeoIpKeys,
  searchGeoSiteKeys,
} from "@/lib/api/geo";
import { cn, formatNumber } from "@/lib/utils";

type GeoCatalogKind = "site" | "ip";
type KeyItem = Awaited<ReturnType<typeof searchGeoSiteKeys>>[number];
type SiteDetail = Awaited<ReturnType<typeof fetchGeoSiteDetail>>;
type IpDetail = Awaited<ReturnType<typeof fetchGeoIpDetail>>;
type SiteMatchFilter = "all" | "domain" | "full" | "regex" | "plain";
type IpVersionFilter = "all" | "v4" | "v6";

const ENTRY_PAGE_SIZE = 60;

interface GeoKeyCatalogModalProps {
  open: boolean;
  initialKind: GeoCatalogKind;
  initialSourceName: string | null;
  initialKey: string | null;
  onOpenChange: (open: boolean) => void;
}

export function GeoKeyCatalogModal({
  open,
  initialKind,
  initialSourceName,
  initialKey,
  onOpenChange,
}: GeoKeyCatalogModalProps) {
  const { t } = useTranslation();

  const [kind, setKind] = useState<GeoCatalogKind>(initialKind);
  const [sourceScope, setSourceScope] = useState<string | null>(initialSourceName);
  const [searchQuery, setSearchQuery] = useState("");
  const [keys, setKeys] = useState<KeyItem[]>([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [keysError, setKeysError] = useState(false);

  const [selected, setSelected] = useState<KeyItem | null>(
    initialSourceName && initialKey ? { name: initialSourceName, key: initialKey } : null,
  );
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [siteDetail, setSiteDetail] = useState<SiteDetail | null>(null);
  const [siteAttrs, setSiteAttrs] = useState<string[]>([]);
  const [ipDetail, setIpDetail] = useState<IpDetail | null>(null);

  const [entryFilter, setEntryFilter] = useState("");
  const [selectedAttr, setSelectedAttr] = useState<string | null>(null);
  const [matchFilter, setMatchFilter] = useState<SiteMatchFilter>("all");
  const [ipVersionFilter, setIpVersionFilter] = useState<IpVersionFilter>("all");
  const [visibleLimit, setVisibleLimit] = useState(ENTRY_PAGE_SIZE);

  // Sync modal opening target cleanly.
  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    setSourceScope(initialSourceName);
    setSearchQuery("");
    setSelected(
      initialSourceName && initialKey ? { name: initialSourceName, key: initialKey } : null,
    );
    setEntryFilter("");
    setSelectedAttr(null);
    setMatchFilter("all");
    setIpVersionFilter("all");
    setVisibleLimit(ENTRY_PAGE_SIZE);
  }, [open, initialKind, initialSourceName, initialKey]);

  // Live debounced key catalog search.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setKeysLoading(true);
    setKeysError(false);

    const timer = window.setTimeout(() => {
      const params = {
        ...(sourceScope ? { name: sourceScope } : {}),
        ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
        limit: 80,
      };
      const request =
        kind === "site"
          ? searchGeoSiteKeys(params, controller.signal)
          : searchGeoIpKeys(params, controller.signal);

      void request
        .then((items) => {
          if (controller.signal.aborted) return;
          setKeys(items);
          setSelected((prev) => {
            if (prev && items.some((item) => item.name === prev.name && item.key === prev.key)) {
              return prev;
            }
            if (prev && searchQuery.trim() === "" && (!sourceScope || prev.name === sourceScope)) {
              return prev;
            }
            return items[0] ?? null;
          });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setKeys([]);
          setKeysError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setKeysLoading(false);
        });
    }, 160);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, kind, sourceScope, searchQuery]);

  // Fetch live detail (+ attributes for GeoSite) whenever selected key changes.
  useEffect(() => {
    if (!open || !selected) {
      setSiteDetail(null);
      setSiteAttrs([]);
      setIpDetail(null);
      setDetailLoading(false);
      setDetailError(false);
      return;
    }

    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(false);
    setEntryFilter("");
    setSelectedAttr(null);
    setMatchFilter("all");
    setIpVersionFilter("all");
    setVisibleLimit(ENTRY_PAGE_SIZE);

    if (kind === "site") {
      setIpDetail(null);
      void Promise.all([
        fetchGeoSiteDetail(selected, controller.signal),
        fetchGeoSiteAttributes(selected, controller.signal).catch(() => [] as string[]),
      ])
        .then(([detail, attrs]) => {
          if (controller.signal.aborted) return;
          setSiteDetail(detail);
          setSiteAttrs(attrs);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setSiteDetail(null);
          setSiteAttrs([]);
          setDetailError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setDetailLoading(false);
        });
    } else {
      setSiteDetail(null);
      setSiteAttrs([]);
      void fetchGeoIpDetail(selected, controller.signal)
        .then((detail) => {
          if (controller.signal.aborted) return;
          setIpDetail(detail);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setIpDetail(null);
          setDetailError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setDetailLoading(false);
        });
    }

    return () => controller.abort();
  }, [open, kind, selected]);

  const kindOptions = useMemo<SegmentedOption<GeoCatalogKind>[]>(
    () => [
      { value: "site", label: t("geo.kind.site") },
      { value: "ip", label: t("geo.kind.ip") },
    ],
    [t],
  );

  const siteMatchOptions = useMemo<SegmentedOption<SiteMatchFilter>[]>(
    () => [
      { value: "all", label: t("geo.catalogModal.allMatchTypes") },
      { value: "domain", label: t("geo.matchTypes.domain") },
      { value: "full", label: t("geo.matchTypes.full") },
      { value: "plain", label: t("geo.matchTypes.plain") },
      { value: "regex", label: t("geo.matchTypes.regex") },
    ],
    [t],
  );

  const ipVersionOptions = useMemo<SegmentedOption<IpVersionFilter>[]>(
    () => [
      { value: "all", label: t("geo.catalogModal.allIpVersions") },
      { value: "v4", label: t("geo.catalogModal.ipv4Only") },
      { value: "v6", label: t("geo.catalogModal.ipv6Only") },
    ],
    [t],
  );

  const filteredSiteEntries = useMemo(() => {
    const all = siteDetail?.values ?? [];
    const term = entryFilter.trim().toLowerCase();
    return all.filter((entry) => {
      if (matchFilter !== "all" && entry.match_type !== matchFilter) return false;
      if (selectedAttr && !entry.attributes.includes(selectedAttr)) return false;
      if (!term) return true;
      return (
        entry.value.toLowerCase().includes(term) ||
        entry.match_type.toLowerCase().includes(term) ||
        entry.attributes.some((attr) => attr.toLowerCase().includes(term))
      );
    });
  }, [siteDetail, entryFilter, matchFilter, selectedAttr]);

  const filteredIpEntries = useMemo(() => {
    const all = ipDetail?.values ?? [];
    const term = entryFilter.trim().toLowerCase();
    return all.filter((entry) => {
      const isV6 = entry.ip.includes(":");
      if (ipVersionFilter === "v4" && isV6) return false;
      if (ipVersionFilter === "v6" && !isV6) return false;
      if (!term) return true;
      return `${entry.ip}/${entry.prefix}`.toLowerCase().includes(term);
    });
  }, [ipDetail, entryFilter, ipVersionFilter]);

  const totalEntries =
    kind === "site" ? (siteDetail?.values.length ?? 0) : (ipDetail?.values.length ?? 0);
  const filteredCount = kind === "site" ? filteredSiteEntries.length : filteredIpEntries.length;
  const shownCount = Math.min(visibleLimit, filteredCount);
  const remainingCount = Math.max(0, filteredCount - shownCount);

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t("geo.catalogModal.title")}
      description={t("geo.catalogModal.description")}
      closeLabel={t("geo.catalogModal.close")}
      footer={
        <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
          {t("geo.catalogModal.close")}
        </Button>
      }
    >
      <div data-slot="geo-key-catalog-modal" className="space-y-4">
        {/* Top Controls: Kind switcher + optional source scope pill + live key search */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl
              variant="field"
              options={kindOptions}
              value={kind}
              onChange={(next) => {
                setKind(next);
                setSourceScope(null);
                setSelected(null);
              }}
              ariaLabel={t("geo.catalogModal.kindLabel")}
              size="xs"
            />

            {sourceScope ? (
              <div className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-badge border border-accent/25 bg-accent-soft px-2 py-0.5 text-xs text-accent">
                <span className="min-w-0 font-mono [overflow-wrap:anywhere]">
                  {t("geo.catalogModal.sourceScope", { name: sourceScope })}
                </span>
                <button
                  type="button"
                  aria-label={t("geo.catalogModal.clearSourceScope")}
                  onClick={() => setSourceScope(null)}
                  className="cursor-pointer rounded-badge p-0.5 hover:bg-accent/15"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <Input
            id="geo-key-catalog-search"
            aria-label={t("geo.catalogModal.searchPlaceholder")}
            value={searchQuery}
            placeholder={t("geo.catalogModal.searchPlaceholder")}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            leading={<Search className="size-4 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />}
            trailing={
              searchQuery ? (
                <button
                  type="button"
                  aria-label={t("geo.probe.clear")}
                  onClick={() => setSearchQuery("")}
                  className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-badge text-hint hover:bg-surface-subtle hover:text-ink"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              ) : null
            }
          />
        </div>

        {/* Key Picker Strip */}
        <div className="space-y-2 border-t border-hairline pt-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-muted">
              {keysLoading
                ? t("geo.catalogModal.searchingKeys")
                : t("geo.catalogModal.keysCount", { count: keys.length })}
            </span>
          </div>

          {keysError ? (
            <FormError>{t("geo.catalogModal.keysError")}</FormError>
          ) : keys.length === 0 && !keysLoading ? (
            <p className="text-xs text-hint">{t("geo.catalogModal.keysEmpty")}</p>
          ) : (
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {keys.map((item) => {
                const isSelected = selected?.name === item.name && selected?.key === item.key;
                return (
                  <button
                    key={`${item.name}\0${item.key}`}
                    type="button"
                    data-slot="geo-catalog-key-item"
                    aria-pressed={isSelected}
                    onClick={() => setSelected(item)}
                    className={cn(
                      "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-badge border px-2 py-1 font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                      isSelected
                        ? "border-accent bg-accent text-on-accent"
                        : "border-hairline bg-surface text-ink hover:border-accent/45 hover:bg-accent-soft/45",
                    )}
                  >
                    <span className="truncate font-semibold">{item.key}</span>
                    {!sourceScope ? (
                      <span
                        className={cn(
                          "max-w-[8rem] truncate text-[0.6875rem]",
                          isSelected ? "text-on-accent/80" : "text-hint",
                        )}
                      >
                        {item.name}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Key Live Detail Pane */}
        <div className="space-y-3 border-t border-hairline pt-3">
          {!selected ? (
            <p className="py-6 text-center text-xs text-muted">
              {t("geo.catalogModal.selectKeyPrompt")}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-xs">
                  <span className="truncate text-muted">{selected.name}</span>
                  <span className="text-hint" aria-hidden="true">·</span>
                  <span className="font-semibold text-ink">{selected.key}</span>
                </div>
                {!detailLoading && !detailError ? (
                  <Badge variant="neutral" size="sm">
                    {t("geo.catalogModal.showingEntries", {
                      shown: formatNumber(shownCount),
                      filtered: formatNumber(filteredCount),
                      total: formatNumber(totalEntries),
                    })}
                  </Badge>
                ) : null}
              </div>

              {detailLoading ? (
                <p className="py-6 text-center text-xs text-muted">
                  {t("geo.catalogModal.loadingDetail")}
                </p>
              ) : detailError ? (
                <FormError>{t("geo.catalogModal.detailError")}</FormError>
              ) : (
                <div className="space-y-3">
                  {/* Local Entry Filter + Match Type / IP Version Filter */}
                  <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                    <Input
                      id="geo-key-entry-filter"
                      aria-label={t("geo.catalogModal.entryFilterPlaceholder")}
                      value={entryFilter}
                      placeholder={t("geo.catalogModal.entryFilterPlaceholder")}
                      onChange={(event) => {
                        setEntryFilter(event.currentTarget.value);
                        setVisibleLimit(ENTRY_PAGE_SIZE);
                      }}
                      leading={<Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />}
                    />
                    {kind === "site" ? (
                      <SegmentedControl
                        variant="field"
                        options={siteMatchOptions}
                        value={matchFilter}
                        onChange={(next) => {
                          setMatchFilter(next);
                          setVisibleLimit(ENTRY_PAGE_SIZE);
                        }}
                        ariaLabel={t("geo.catalogModal.matchFilterLabel")}
                        size="xs"
                      />
                    ) : (
                      <SegmentedControl
                        variant="field"
                        options={ipVersionOptions}
                        value={ipVersionFilter}
                        onChange={(next) => {
                          setIpVersionFilter(next);
                          setVisibleLimit(ENTRY_PAGE_SIZE);
                        }}
                        ariaLabel={t("geo.catalogModal.ipVersionLabel")}
                        size="xs"
                      />
                    )}
                  </div>

                  {/* GeoSite Attribute Filter Chips */}
                  {kind === "site" && siteAttrs.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[0.6875rem] font-medium text-muted">
                        {t("geo.catalogModal.attributesLabel")}
                      </span>
                      <button
                        type="button"
                        aria-pressed={selectedAttr === null}
                        onClick={() => {
                          setSelectedAttr(null);
                          setVisibleLimit(ENTRY_PAGE_SIZE);
                        }}
                        className={cn(
                          "cursor-pointer rounded-badge border px-2 py-0.5 text-[0.6875rem] transition-colors",
                          selectedAttr === null
                            ? "border-accent/40 bg-accent-soft font-medium text-accent"
                            : "border-hairline bg-surface-subtle text-muted hover:text-ink",
                        )}
                      >
                        {t("geo.catalogModal.allAttributes")}
                      </button>
                      {siteAttrs.map((attr) => {
                        const active = selectedAttr === attr;
                        return (
                          <button
                            key={attr}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSelectedAttr(active ? null : attr);
                              setVisibleLimit(ENTRY_PAGE_SIZE);
                            }}
                            className={cn(
                              "cursor-pointer rounded-badge border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors",
                              active
                                ? "border-cache bg-healthy-soft font-medium text-cache"
                                : "border-hairline bg-surface text-muted hover:border-cache/40 hover:text-ink",
                            )}
                          >
                            {`@${attr}`}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* Entry List */}
                  {filteredCount === 0 ? (
                    <p className="py-5 text-center text-xs text-hint">
                      {t("geo.catalogModal.entriesEmpty")}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <ul
                        data-slot="geo-entry-list"
                        className="max-h-64 divide-y divide-hairline overflow-y-auto rounded-control border border-hairline"
                      >
                        {kind === "site"
                          ? filteredSiteEntries.slice(0, visibleLimit).map((entry, idx) => (
                              <li
                                key={`${entry.match_type}:${entry.value}:${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted">
                                    {t(`geo.matchTypes.${entry.match_type}`)}
                                  </span>
                                  <span className="min-w-0 flex-1 font-mono text-ink [overflow-wrap:anywhere]">
                                    {entry.value}
                                  </span>
                                </div>
                                {entry.attributes.length > 0 ? (
                                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                                    {entry.attributes.map((attr) => (
                                      <span
                                        key={attr}
                                        className="rounded-badge bg-healthy-soft px-1.5 py-0.5 font-mono text-[0.6875rem] text-cache"
                                      >
                                        {`@${attr}`}
                                      </span>
                                    ))}
                                  </div>
                                ) : null}
                              </li>
                            ))
                          : filteredIpEntries.slice(0, visibleLimit).map((entry, idx) => {
                              const isV6 = entry.ip.includes(":");
                              return (
                                <li
                                  key={`${entry.ip}/${entry.prefix}:${idx}`}
                                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                                >
                                  <span className="font-mono text-ink tabular-nums">
                                    {`${entry.ip}/${entry.prefix}`}
                                  </span>
                                  <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted">
                                    {isV6
                                      ? t("geo.catalogModal.ipv6Only")
                                      : t("geo.catalogModal.ipv4Only")}
                                  </span>
                                </li>
                              );
                            })}
                      </ul>

                      {remainingCount > 0 ? (
                        <div className="flex justify-center">
                          <Button
                            type="button"
                            variant="secondary"
                            size="xs"
                            onClick={() => setVisibleLimit((prev) => prev + ENTRY_PAGE_SIZE)}
                          >
                            {t("geo.catalogModal.showMore", {
                              remaining: formatNumber(remainingCount),
                            })}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
