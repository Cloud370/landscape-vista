import { useState, type ComponentProps, type ReactNode } from "react";
import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { GuideTopic } from "@/lib/guide/registry";
import { cn } from "@/lib/utils";
import { GuideHoverCard, type GuideFactData } from "./guide-hover-card";

export function FormError({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <p data-slot="form-error" id={id} role="alert" className="flex items-start gap-1.5 text-xs leading-5 text-danger">
      <CircleAlert className="mt-[3px] size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      {children}
    </p>
  );
}

export function FormField({ htmlFor, label, children, error, guideTopic, guideFacts }: {
  htmlFor: string;
  label: string;
  children: ReactNode;
  error?: string;
  guideTopic?: GuideTopic;
  guideFacts?: readonly GuideFactData[];
}) {
  return (
    <div data-slot="form-field" className="grid min-w-0 content-start gap-1.5">
      {guideTopic ? (
        <div className="flex items-center">
          <GuideHoverCard topic={guideTopic} facts={guideFacts ?? []} triggerSlot="field-hint">
            <span className="text-[13px] font-medium">{label}</span>
          </GuideHoverCard>
          <label className="sr-only" htmlFor={htmlFor}>{label}</label>
        </div>
      ) : (
        <label className="text-[13px] font-medium" htmlFor={htmlFor}>{label}</label>
      )}
      {children}
      {error && <FormError id={`${htmlFor}-error`}>{error}</FormError>}
    </div>
  );
}

type InputProps = Omit<ComponentProps<"input">, "size"> & {
  size?: "sm" | "md";
  leading?: ReactNode;
  trailing?: ReactNode;
};

export function Input({ className, leading, trailing, size = "md", ...props }: InputProps) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-control border border-hairline bg-surface shadow-card",
        size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm max-md:h-10",
        "text-muted transition-[border-color,box-shadow,color] hover:border-muted/40",
        "focus-within:border-accent focus-within:text-accent focus-within:ring-3 focus-within:ring-accent/10",
        "has-[:disabled]:opacity-60 has-[[aria-invalid=true]]:border-danger/60 has-[[aria-invalid=true]]:ring-danger/10",
        className,
      )}
    >
      {leading}
      <input
        data-slot="input"
        className="h-full w-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-hint disabled:cursor-not-allowed max-md:text-base"
        {...props}
      />
      {trailing}
    </div>
  );
}

export function PasswordInput(props: Omit<InputProps, "type" | "trailing">) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <Input
      {...props}
      type={visible ? "text" : "password"}
      trailing={
        <button
          data-slot="password-toggle"
          type="button"
          aria-label={t(visible ? "forms.hidePassword" : "forms.showPassword")}
          aria-controls={props.id}
          disabled={props.disabled}
          className="-mr-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-control text-hint outline-accent transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setVisible(!visible)}
        >
          <Icon className="size-4" strokeWidth={1.6} aria-hidden="true" />
        </button>
      }
    />
  );
}
