import { useEffect, useRef, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FormError, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createTag, removeTag, updateTag } from "@/lib/api/devices";
import type { DeviceTag } from "@/lib/domain/devices";
import { cn } from "@/lib/utils";

const TAG_COLOR_SWATCHES = [
  "#2f5be0",
  "#0e98a6",
  "#1e9455",
  "#c47a0a",
  "#5d6bc0",
  "#d03a3f",
  "#6b788d",
] as const;

interface DeviceTagsFieldProps {
  sessionId: number;
  tags: readonly DeviceTag[];
  selectedTagIds: readonly string[];
  onToggleTag: (tagId: string) => void;
  onSelectTagForSession: (tagId: string, sessionId: number) => void;
  onDeselectTagForSession: (tagId: string, sessionId: number) => void;
  disabled?: boolean;
}

export function DeviceTagsField({
  sessionId,
  tags,
  selectedTagIds,
  onToggleTag,
  onSelectTagForSession,
  onDeselectTagForSession,
  disabled = false,
}: DeviceTagsFieldProps) {
  const { t } = useTranslation();
  const { notify } = useToast();

  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState(false);
  const [editingTag, setEditingTag] = useState<DeviceTag | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftColor, setDraftColor] = useState<string>(TAG_COLOR_SWATCHES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeSessionRef = useRef(sessionId);
  activeSessionRef.current = sessionId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Reset inline editor state whenever the parent modal switches entity or reopens.
  useEffect(() => {
    setCreating(false);
    setManaging(false);
    setEditingTag(null);
    setDraftName("");
    setError(null);
    setBusy(false);
  }, [sessionId]);

  const openCreator = () => {
    setEditingTag(null);
    setDraftName("");
    setDraftColor(TAG_COLOR_SWATCHES[tags.length % TAG_COLOR_SWATCHES.length]!);
    setError(null);
    setCreating(true);
  };

  const openEditor = (tag: DeviceTag) => {
    setCreating(false);
    setEditingTag(tag);
    setDraftName(tag.name);
    setDraftColor(tag.color || TAG_COLOR_SWATCHES[0]);
    setError(null);
  };

  const closeEditor = () => {
    setCreating(false);
    setEditingTag(null);
    setDraftName("");
    setError(null);
  };

  const handleSubmitTag = async () => {
    const cleanName = draftName.trim();
    if (!cleanName) {
      setError(t("devices.modal.errors.tagNameRequired"));
      return;
    }
    const callSession = activeSessionRef.current;
    setBusy(true);
    setError(null);

    if (editingTag) {
      const result = await updateTag(editingTag, { name: cleanName, color: draftColor });
      if (!mountedRef.current || activeSessionRef.current !== callSession) return;
      setBusy(false);
      if (result.kind === "success") {
        notify(t("devices.modal.toast.tagUpdated", { name: cleanName }), "success");
        closeEditor();
      } else if (result.kind === "stale" || result.kind === "conflict") {
        setError(t("devices.modal.errors.tagConflict"));
      } else {
        setError(t("devices.modal.errors.tagFailed"));
      }
      return;
    }

    const result = await createTag({ name: cleanName, color: draftColor });
    if (!mountedRef.current || activeSessionRef.current !== callSession) return;
    setBusy(false);
    if (result.kind === "success") {
      const createdId = result.data?.id;
      if (createdId) {
        onSelectTagForSession(createdId, callSession);
      }
      notify(t("devices.modal.toast.tagCreated", { name: cleanName }), "success");
      closeEditor();
    } else if (result.kind === "stale" || result.kind === "conflict") {
      setError(t("devices.modal.errors.tagConflict"));
    } else {
      setError(t("devices.modal.errors.tagFailed"));
    }
  };

  const handleDeleteTag = async (tag: DeviceTag) => {
    const callSession = activeSessionRef.current;
    setBusy(true);
    setError(null);
    const result = await removeTag(tag.id);
    if (!mountedRef.current || activeSessionRef.current !== callSession) return;
    setBusy(false);
    if (result.kind === "success") {
      onDeselectTagForSession(tag.id, callSession);
      if (editingTag?.id === tag.id) closeEditor();
      notify(t("devices.modal.toast.tagDeleted", { name: tag.name }), "success");
    } else {
      setError(t("devices.modal.errors.tagFailed"));
    }
  };

  const showEditor = creating || editingTag !== null;

  return (
    <div data-slot="device-tags-field" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-ink">{t("devices.modal.form.tags")}</span>
        <div className="flex items-center gap-1.5">
          {tags.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled || busy}
              onClick={() => {
                setManaging((prev) => !prev);
                if (managing) closeEditor();
              }}
            >
              {t(managing ? "devices.modal.form.doneManageTags" : "devices.modal.form.manageTags")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-action="add-device-tag"
            disabled={disabled || busy}
            onClick={openCreator}
          >
            <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
            <span>{t("devices.modal.form.addTag")}</span>
          </Button>
        </div>
      </div>

      {tags.length === 0 && !showEditor ? (
        <p className="text-xs text-hint">{t("devices.modal.form.noTagsYet")}</p>
      ) : null}

      {tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map((tag) => {
            const selected = selectedTagIds.includes(tag.id);
            return (
              <div
                key={tag.id}
                className={cn(
                  "inline-flex max-w-full items-center rounded-control border text-xs transition-colors",
                  selected
                    ? "border-accent/30 bg-accent-soft text-accent"
                    : "border-hairline bg-surface-subtle/60 text-muted",
                )}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled || busy}
                  onClick={() => onToggleTag(tag.id)}
                  className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 px-2.5 py-1 font-medium focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed"
                >
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="truncate">{tag.name}</span>
                  {selected ? <Check className="size-3 shrink-0" strokeWidth={2.2} aria-hidden="true" /> : null}
                </button>

                {managing ? (
                  <span className="flex shrink-0 items-center border-l border-hairline/70 px-1">
                    <button
                      type="button"
                      aria-label={t("devices.modal.form.tagSave")}
                      disabled={disabled || busy}
                      onClick={() => openEditor(tag)}
                      className="inline-flex size-5 cursor-pointer items-center justify-center rounded-badge text-hint transition-colors hover:bg-surface hover:text-ink"
                    >
                      <Pencil className="size-3" strokeWidth={1.7} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={t("devices.modal.form.tagDeleteConfirm", { name: tag.name })}
                      disabled={disabled || busy}
                      onClick={() => void handleDeleteTag(tag)}
                      className="inline-flex size-5 cursor-pointer items-center justify-center rounded-badge text-hint transition-colors hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="size-3" strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {showEditor ? (
        <div className="space-y-2 rounded-control border border-hairline bg-surface-subtle/40 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={draftName}
              onChange={(event) => {
                setDraftName(event.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleSubmitTag();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  closeEditor();
                }
              }}
              placeholder={t("devices.modal.form.tagNamePlaceholder")}
              disabled={busy}
              aria-label={t("devices.modal.form.tagNamePlaceholder")}
              className="min-w-[10rem] flex-1"
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-action="submit-device-tag"
              disabled={busy}
              onClick={() => void handleSubmitTag()}
            >
              {t(editingTag ? "devices.modal.form.tagSave" : "devices.modal.form.tagCreate")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("forms.cancel")}
              disabled={busy}
              onClick={closeEditor}
            >
              <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </Button>
          </div>

          <div
            role="radiogroup"
            aria-label={t("devices.modal.form.tagColorLabel")}
            className="flex flex-wrap items-center gap-1.5"
          >
            {TAG_COLOR_SWATCHES.map((swatch) => {
              const active = draftColor.toLowerCase() === swatch.toLowerCase();
              return (
                <button
                  key={swatch}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={swatch}
                  disabled={busy}
                  onClick={() => setDraftColor(swatch)}
                  className={cn(
                    "flex size-5 cursor-pointer items-center justify-center rounded-full border transition-transform focus-visible:outline-2 focus-visible:outline-accent",
                    active ? "scale-110 border-ink" : "border-transparent opacity-80 hover:opacity-100",
                  )}
                  style={{ backgroundColor: swatch }}
                >
                  {active ? <Check className="size-3 text-on-accent" strokeWidth={2.5} aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>

          {error ? <FormError>{error}</FormError> : null}
        </div>
      ) : error ? (
        <FormError>{error}</FormError>
      ) : null}
    </div>
  );
}
