import { useEffect, useId, useRef, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FormError, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createTag, removeTag, updateTag } from "@/lib/api/devices";
import type { DeviceTag } from "@/lib/domain/devices";
import { cn } from "@/lib/utils";

// Colors are saved with the tag and need to remain legible across themes.
const tagColors = [
  { color: "#2f5be0", name: "blue" },
  { color: "#0e98a6", name: "teal" },
  { color: "#1e9455", name: "green" },
  { color: "#c47a0a", name: "amber" },
  { color: "#5d6bc0", name: "indigo" },
  { color: "#d03a3f", name: "red" },
  { color: "#6b788d", name: "gray" },
] as const;
const defaultTagColor = tagColors[0].color;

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
  const editorId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const editorTrigger = useRef<HTMLButtonElement>(null);

  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState(false);
  const [editingTag, setEditingTag] = useState<DeviceTag | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftColor, setDraftColor] = useState<string>(defaultTagColor);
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

  const openCreator = (trigger: HTMLButtonElement) => {
    editorTrigger.current = trigger;
    setEditingTag(null);
    setDraftName("");
    setDraftColor(tagColors[tags.length % tagColors.length]!.color);
    setError(null);
    setCreating(true);
  };

  const openEditor = (tag: DeviceTag, trigger: HTMLButtonElement) => {
    editorTrigger.current = trigger;
    setCreating(false);
    setEditingTag(tag);
    setDraftName(tag.name);
    setDraftColor(tag.color || defaultTagColor);
    setError(null);
  };

  const closeEditor = () => {
    const trigger = editorTrigger.current;
    window.requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
    setCreating(false);
    setEditingTag(null);
    setDraftName("");
    setError(null);
  };

  const handleSubmitTag = async () => {
    if (busy || disabled) return;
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
  const customColor = editingTag?.color;
  const availableColors = customColor && !tagColors.some(({ color }) => color.toLowerCase() === customColor.toLowerCase())
    ? [...tagColors, { color: customColor, name: "custom" }]
    : tagColors;
  useEffect(() => {
    if (showEditor) nameRef.current?.focus();
  }, [showEditor, editingTag?.id]);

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
            onClick={(event) => openCreator(event.currentTarget)}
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
                  <Check className={cn("size-3 shrink-0", !selected && "invisible")} strokeWidth={2.2} aria-hidden="true" />
                </button>

                {managing ? (
                  <span className="flex shrink-0 items-center border-l border-hairline/70 px-1">
                    <button
                      type="button"
                      aria-label={t("devices.modal.form.editTag", { name: tag.name })}
                      disabled={disabled || busy}
                      onClick={(event) => openEditor(tag, event.currentTarget)}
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
        <div className="space-y-2 border-t border-hairline pt-2">
          <div className="flex min-w-0 items-center gap-2">
            <Input
              ref={nameRef}
              value={draftName}
              onChange={(event) => {
                setDraftName(event.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleSubmitTag();
                }
              }}
              placeholder={t("devices.modal.form.tagNamePlaceholder")}
              disabled={busy || disabled}
              aria-label={t("devices.modal.form.tagNamePlaceholder")}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${editorId}-error` : undefined}
              className="flex-1"
            />
            <Button
              type="button"
              variant="primary"
              size="lg"
              data-action="submit-device-tag"
              disabled={busy || disabled}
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
            {availableColors.map(({ color, name }) => {
              const active = draftColor.toLowerCase() === color.toLowerCase();
              return (
                <label key={color} className="relative inline-flex cursor-pointer">
                  <input type="radio" name={editorId} aria-label={t(`devices.modal.form.tagColors.${name}`)} value={color}
                    checked={active} disabled={busy || disabled} onChange={() => setDraftColor(color)}
                    className="peer sr-only" />
                  <span aria-hidden="true"
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
                      active ? "border-ink" : "border-transparent opacity-80 hover:opacity-100",
                    )}
                    style={{ backgroundColor: color }}>
                    {active && <Check className="size-3 text-on-accent" strokeWidth={2.5} />}
                  </span>
                </label>
              );
            })}
          </div>

          {error ? <FormError id={`${editorId}-error`}>{error}</FormError> : null}
        </div>
      ) : error ? (
        <FormError>{error}</FormError>
      ) : null}
    </div>
  );
}
