import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { GuideTopic } from "@/lib/guide/registry";
import { GuideHoverCard, type GuideFactData } from "./guide-hover-card";
import { positionControlPopover } from "./control-popover";
import { cn } from "@/lib/utils";

type SwitchProps = Pick<
  ComponentProps<"button">,
  "id" | "disabled" | "className" | "aria-label" | "aria-labelledby" | "aria-describedby"
> & {
  "data-action"?: string;
  checked: boolean;
  size?: "sm" | "md";
  onCheckedChange: (checked: boolean) => void;
};

export function Switch({
  checked,
  size = "md",
  onCheckedChange,
  className,
  ...props
}: SwitchProps) {
  return (
    <button
      {...props}
      type="button"
      data-slot="switch"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
        size === "sm" ? "h-4.5 w-8" : "h-5 w-9",
        checked ? "bg-accent" : "bg-switch-off",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none rounded-full bg-surface shadow-control transition-transform motion-reduce:transition-none",
          size === "sm" ? "size-3.5" : "size-4",
          checked && (size === "sm" ? "translate-x-3.5" : "translate-x-4"),
        )}
      />
    </button>
  );
}

export function SwitchRow({
  id: explicitId,
  label,
  hint,
  info,
  guideTopic,
  guideFacts,
  checked,
  disabled,
  onChange,
  "aria-describedby": describedBy,
}: {
  id?: string;
  label: string;
  hint?: string;
  info?: ReactNode;
  guideTopic?: GuideTopic;
  guideFacts?: readonly GuideFactData[];
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  "aria-describedby"?: string;
}) {
  const autoId = useId();
  const id = explicitId ?? autoId;
  const labelId = `${id}-label`;
  const hintId = hint ? `${id}-hint` : undefined;
  const infoId = info && !guideTopic ? `${id}-info` : undefined;
  return (
    <div data-slot="switch-row" className="flex min-h-10 items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
        {guideTopic ? (
          <>
            <GuideHoverCard topic={guideTopic} facts={guideFacts ?? []} triggerSlot="field-hint" tip={info}>
              <span id={labelId} className="text-[13px] font-medium text-ink">{label}</span>
            </GuideHoverCard>
            <label className="sr-only" htmlFor={id}>{label}</label>
          </>
        ) : (
          <>
            <label id={labelId} htmlFor={id} className="cursor-pointer text-[13px] font-medium text-ink">
              {label}
            </label>
            {infoId ? <FieldHint id={infoId} label={label}>{info}</FieldHint> : null}
          </>
        )}
        {hint ? <span id={hintId} className="text-xs text-muted">{hint}</span> : null}
      </div>
      <Switch
        id={id}
        checked={checked}
        aria-labelledby={labelId}
        aria-describedby={[hintId, infoId, describedBy].filter(Boolean).join(" ") || undefined}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}

function FieldHint({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function show() {
    window.clearTimeout(timer.current);
    panel.current?.showPopover();
  }

  function leave() {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!pinned.current && !trigger.current?.matches(":focus-visible") && !panel.current?.matches(":focus-within")) {
        panel.current?.hidePopover();
      }
    }, 180);
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-slot="field-hint"
        popoverTarget={id}
        aria-label={t("guide.explain", { title: label })}
        aria-expanded={open}
        aria-controls={id}
        className="inline-flex size-5 shrink-0 cursor-help items-center justify-center rounded-sm text-muted outline-accent hover:text-accent focus-visible:outline-2"
        onPointerEnter={(event) => { if (event.pointerType !== "touch") show(); }}
        onPointerLeave={(event) => { if (event.pointerType !== "touch") leave(); }}
        onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) show(); }}
        onBlur={leave}
        onClick={(event) => {
          event.preventDefault();
          if (pinned.current) {
            pinned.current = false;
            panel.current?.hidePopover();
          } else {
            pinned.current = true;
            show();
          }
        }}
      >
        <CircleHelp className="size-3.5" aria-hidden="true" />
      </button>
      <span
        ref={panel}
        id={id}
        popover="auto"
        data-control-popover
        className="glass-surface invisible fixed inset-auto m-0 w-[min(18rem,100vw-1.5rem)] overflow-y-auto rounded-card border border-hairline p-3 text-xs leading-relaxed text-ink shadow-overlay data-[positioned]:visible"
        onBeforeToggle={(event) => { delete event.currentTarget.dataset.positioned; }}
        onToggle={(event) => {
          const popup = event.currentTarget;
          const visible = popup.matches(":popover-open");
          setOpen(visible);
          if (visible && trigger.current) positionControlPopover(popup, trigger.current, "start");
          if (!visible) pinned.current = false;
        }}
        onPointerEnter={() => window.clearTimeout(timer.current)}
        onPointerLeave={leave}
      >
        {children}
      </span>
    </>
  );
}
