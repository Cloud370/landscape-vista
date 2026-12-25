import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ChevronDown, RefreshCw, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { FormError } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { sessionManager } from "@/lib/api/session";
import type {
  FieldValidationIssue,
  PatchBuildResult,
  ValidationErrors,
} from "@/lib/domain/system-config-forms";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

type SaveOutcome =
  | { readonly kind: "success"; readonly data: void }
  | { readonly kind: "stale" | "conflict" | "validation" | "error"; readonly error: unknown };

export function formatValidationIssue(
  t: TFunction,
  issue?: FieldValidationIssue,
): string | undefined {
  if (!issue) return undefined;
  return t(`general.validation.${issue.code}`, { min: issue.min, max: issue.max });
}

export function defaultPlaceholder(t: TFunction, value: string | number): string {
  return t("general.defaultValue", { value: String(value) });
}

type DirtyReporter = (sectionKey: string, dirty: boolean) => void;

const GeneralDirtyContext = createContext<DirtyReporter | null>(null);

export function GeneralDirtyProvider({
  onDirtyChange,
  children,
}: {
  onDirtyChange: DirtyReporter;
  children: ReactNode;
}) {
  return (
    <GeneralDirtyContext.Provider value={onDirtyChange}>
      {children}
    </GeneralDirtyContext.Provider>
  );
}

export function useConfigSection<
  TSnapshot,
  TConfig extends object,
  TDraft extends object,
  TPatch,
>({
  sectionKey,
  enabled = true,
  fetch: loadSection,
  save,
  getConfig,
  fromSnapshot,
  isDirty,
  validate,
  onValidationError,
}: {
  sectionKey: string;
  enabled?: boolean;
  fetch: (signal?: AbortSignal) => Promise<TSnapshot>;
  save: (original: TSnapshot, patch: TPatch) => Promise<SaveOutcome>;
  getConfig: (snapshot: TSnapshot) => TConfig;
  fromSnapshot: (config: TConfig) => TDraft;
  isDirty: (config: TConfig, draft: TDraft) => boolean;
  validate: (config: TConfig, draft: TDraft) => PatchBuildResult<TPatch, TDraft>;
  onValidationError?: (errors: ValidationErrors<TDraft>) => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const query = useQuery({
    queryKey: [...queryKeys.config.all, sectionKey],
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => loadSection(signal),
  });

  // Pin the snapshot captured at the first edit so cross-card invalidations never bypass optimistic hashing
  // and raw text editing (like typing newlines) is never stripped before saving.
  const [editState, setEditState] = useState<{ base: TSnapshot; draft: TDraft } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ValidationErrors<TDraft>>({});
  const [cardError, setCardError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  const snapshot = editState?.base ?? query.data ?? null;
  const config = snapshot ? getConfig(snapshot) : null;
  const draft = editState ? editState.draft : config ? fromSnapshot(config) : null;
  const dirty = Boolean(editState && config && isDirty(config, editState.draft));
  const locked = saving || reloading || refreshFailed;
  const reportDirty = useContext(GeneralDirtyContext);

  useEffect(() => {
    if (!reportDirty) return;
    reportDirty(sectionKey, dirty);
    return () => reportDirty(sectionKey, false);
  }, [reportDirty, sectionKey, dirty]);

  function updateDraft(updater: (prev: TDraft) => TDraft) {
    if (locked) return;
    const base = editState?.base ?? query.data;
    if (!base) return;
    const current = editState ? editState.draft : fromSnapshot(getConfig(base));
    setEditState({ base, draft: updater(current) });
    setFieldErrors({});
    setCardError(null);
  }

  function reset() {
    if (locked) return;
    setEditState(null);
    setFieldErrors({});
    setCardError(null);
    setStaleConflict(false);
  }

  async function reload() {
    if (reloading || saving) return;
    const generation = sessionManager.getGeneration();
    setReloading(true);
    setCardError(null);
    const res = await query.refetch();
    if (sessionManager.getGeneration() !== generation) return;
    setReloading(false);
    if (res.isError) {
      setCardError("general.loadFailed");
      return;
    }
    setEditState(null);
    setFieldErrors({});
    setStaleConflict(false);
    setRefreshFailed(false);
    notify(t("general.reloaded"), "info");
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (locked || staleConflict || !snapshot || !config || !draft || !dirty) return;
    const built = validate(config, draft);
    if (!built.ok) {
      setFieldErrors(built.errors);
      setCardError(null);
      onValidationError?.(built.errors);
      return;
    }
    const generation = sessionManager.getGeneration();
    setSaving(true);
    setFieldErrors({});
    setCardError(null);
    const result = await save(snapshot, built.patch);
    if (sessionManager.getGeneration() !== generation) return;
    if (result.kind === "success") {
      notify(t("general.saved"), "success");
      // Keep the card locked on the submitted draft until the fresh hash settles.
      const refreshed = await query.refetch();
      if (sessionManager.getGeneration() !== generation) return;
      setSaving(false);
      if (refreshed.isError) {
        setRefreshFailed(true);
        return;
      }
      setEditState(null);
      setStaleConflict(false);
      setRefreshFailed(false);
      return;
    }
    setSaving(false);
    switch (result.kind) {
      case "stale":
        setStaleConflict(true);
        break;
      case "validation":
        setCardError("general.validationFailed");
        break;
      case "conflict":
        setCardError("general.conflictDomain");
        break;
      default:
        setCardError("general.saveFailed");
        break;
    }
  }

  return {
    query,
    config,
    draft,
    dirty,
    saving,
    reloading,
    locked,
    staleConflict,
    refreshFailed,
    fieldErrors,
    cardError,
    updateDraft,
    reset,
    reload,
    submit,
  };
}

export function SectionGroupHeading({
  children,
  aside,
}: {
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 px-0.5 pt-0.5">
      <h3 className="shrink-0 text-xs font-semibold tracking-wide text-muted">
        {children}
      </h3>
      <div aria-hidden="true" className="h-px flex-1 bg-hairline/80" />
      {aside ? <span className="shrink-0 text-[11px] text-hint">{aside}</span> : null}
    </div>
  );
}

export function SwitchRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  const labelId = `${id}-label`;
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        <label
          id={labelId}
          htmlFor={id}
          className="block cursor-pointer text-[13px] font-medium leading-5 text-ink"
        >
          {label}
        </label>
        {hint ? (
          <p id={hintId} className="text-xs leading-5 text-muted">
            {hint}
          </p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 outline-accent transition-colors focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50",
          checked ? "bg-accent" : "bg-hairline",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none block size-4 rounded-full bg-surface shadow-control transition-transform",
            checked ? "translate-x-4" : "translate-x-0",
          )}
        />
      </button>
    </div>
  );
}

export function AdvancedDisclosure({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="border-t border-hairline pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-control py-1 text-xs font-medium text-muted outline-accent transition-colors hover:text-ink focus-visible:outline-2"
      >
        <ChevronDown
          className={cn("size-3.5 transition-transform", open && "rotate-180")}
          strokeWidth={1.7}
          aria-hidden="true"
        />
        {t(open ? "general.hideAdvanced" : "general.advanced")}
      </button>
      {open ? <div className="mt-3 grid min-w-0 gap-3">{children}</div> : null}
    </div>
  );
}

export function ConfigSectionCard({
  slot,
  icon,
  title,
  titleAddon,
  headerActions,
  topSlot,
  isPending,
  isError,
  hasData,
  onRetryLoad,
  staleConflict,
  refreshFailed,
  reloading,
  onReload,
  cardError,
  dirty,
  saving,
  locked,
  onReset,
  onSubmit,
  children,
}: {
  slot: string;
  icon: LucideIcon;
  title: string;
  titleAddon?: ReactNode;
  headerActions?: ReactNode;
  topSlot?: ReactNode;
  isPending: boolean;
  isError: boolean;
  hasData: boolean;
  onRetryLoad: () => void;
  staleConflict: boolean;
  refreshFailed: boolean;
  reloading: boolean;
  onReload: () => void;
  cardError: string | null;
  dirty: boolean;
  saving: boolean;
  locked: boolean;
  onReset: () => void;
  onSubmit: (event: FormEvent) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const needsReload = staleConflict || refreshFailed;
  const showDirtyAccent = dirty && !refreshFailed;
  return (
    <Card
      padding="none"
      data-slot={slot}
      data-dirty={showDirtyAccent ? "true" : undefined}
      className="relative flex min-w-0 flex-col overflow-hidden"
    >
      {showDirtyAccent ? (
        <span
          aria-hidden="true"
          data-slot="dirty-accent-rail"
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-[2.5px] bg-accent"
        />
      ) : null}
      <CardHeader actions={headerActions}>
        <CardTitle icon={icon}>
          <span className="truncate">{title}</span>
          {showDirtyAccent ? (
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-accent"
            />
          ) : null}
          {titleAddon}
        </CardTitle>
      </CardHeader>
      {topSlot}
      {isPending && !hasData ? (
        <p className="p-4 text-[13px] text-muted sm:p-5">{t("about.loading")}</p>
      ) : isError && !hasData ? (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <FormError>{t("general.loadFailed")}</FormError>
          <Button type="button" size="xs" variant="secondary" onClick={onRetryLoad}>
            <RefreshCw className="size-3" strokeWidth={1.7} />
            {t("common.retry")}
          </Button>
        </div>
      ) : (
        <form
          method="post"
          noValidate
          onSubmit={onSubmit}
          aria-busy={saving || reloading}
          className="flex min-w-0 flex-1 flex-col"
        >
          <div className="min-w-0 flex-1 space-y-4 p-4 sm:p-5">{children}</div>
          {needsReload ? (
            <div
              data-slot={staleConflict ? "config-conflict" : "config-refresh-error"}
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2.5 border-t border-hairline bg-warn-soft/65 px-4 py-3 text-xs sm:px-5"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 size-3.5 shrink-0 text-warn"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-ink">
                    {t(staleConflict ? "general.conflictTitle" : "general.refreshTitle")}
                  </p>
                  <p className="text-muted">
                    {t(staleConflict ? "general.conflictDesc" : "general.refreshDesc")}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-action="reload-config"
                disabled={reloading}
                onClick={onReload}
              >
                <RefreshCw
                  className={cn("size-3", reloading && "motion-safe:animate-spin")}
                  strokeWidth={1.7}
                />
                {t(reloading ? "general.reloading" : "general.reload")}
              </Button>
            </div>
          ) : null}
          {cardError ? (
            <div className="px-4 pb-3 sm:px-5">
              <FormError>{t(cardError)}</FormError>
            </div>
          ) : null}
          <div
            data-slot="card-footer"
            className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-3 sm:px-5"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 text-xs">
              {showDirtyAccent ? (
                <>
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
                  <span className="font-medium text-accent">{t("general.unsaved")}</span>
                </>
              ) : null}
            </span>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-action="reset-section"
                disabled={!dirty || locked}
                onClick={onReset}
              >
                {t("general.reset")}
              </Button>
              <Button
                type="submit"
                size="xs"
                variant="primary"
                data-action="save-section"
                disabled={!dirty || locked || staleConflict}
              >
                {t(saving ? "general.saving" : "general.save")}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Card>
  );
}
