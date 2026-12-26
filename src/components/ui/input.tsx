import { useState, type ComponentProps, type ReactNode } from "react";
import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export function FormError({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <p data-slot="form-error" id={id} role="alert" className="flex items-start gap-1.5 text-xs leading-5 text-danger">
      <CircleAlert className="mt-[3px] size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      {children}
    </p>
  );
}

export function FormField({ htmlFor, label, children, error }: {
  htmlFor: string; label: string; children: ReactNode; error?: string;
}) {
  return (
    <div data-slot="form-field" className="grid min-w-0 content-start gap-1.5">
      <label className="text-[13px] font-medium" htmlFor={htmlFor}>{label}</label>
      {children}
      {error && <FormError id={`${htmlFor}-error`}>{error}</FormError>}
    </div>
  );
}

type InputProps = Omit<ComponentProps<"input">, "size"> & {
  leading?: ReactNode;
  trailing?: ReactNode;
};

export function Input({ className, leading, trailing, ...props }: InputProps) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        "flex h-10 min-w-0 items-center gap-2 rounded-control border border-hairline bg-surface px-3 shadow-card",
        "text-muted transition-[border-color,box-shadow,color] hover:border-muted/40",
        "focus-within:border-accent focus-within:text-accent focus-within:ring-3 focus-within:ring-accent/10",
        "has-[:disabled]:opacity-60 has-[[aria-invalid=true]]:border-danger/60 has-[[aria-invalid=true]]:ring-danger/10",
        className,
      )}
    >
      {leading}
      <input
        data-slot="input"
        className="h-full w-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-hint disabled:cursor-not-allowed md:text-sm"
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
