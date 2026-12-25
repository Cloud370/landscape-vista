import { FilterX, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EmptyRecoveryHint } from "@/lib/domain/collection";
import { cn } from "@/lib/utils";

interface EmptyResultProps {
  kind: "empty" | "filtered";
  title: string;
  description?: string;
  recoveryHints?: readonly EmptyRecoveryHint[];
  formatRecoveryLabel?: (hint: EmptyRecoveryHint) => string;
  clearAllLabel?: string;
  onRemoveCondition?: (conditionId: string) => void;
  onClearAll?: () => void;
  className?: string;
}

export function EmptyResult({
  kind,
  title,
  description,
  recoveryHints = [],
  formatRecoveryLabel,
  clearAllLabel,
  onRemoveCondition,
  onClearAll,
  className,
}: EmptyResultProps) {
  const Icon = kind === "filtered" ? FilterX : Inbox;

  return (
    <div
      data-slot="empty-result"
      data-kind={kind}
      className={cn(
        "flex flex-col items-center justify-center gap-2 border-t border-hairline px-4 py-8 text-center",
        className,
      )}
    >
      <Icon className="size-5 text-hint" strokeWidth={1.6} aria-hidden="true" />
      <p className="text-[0.8125rem] font-medium text-ink">{title}</p>
      {description ? <p className="max-w-md text-xs text-muted">{description}</p> : null}

      {kind === "filtered" && (recoveryHints.length > 0 || onClearAll) ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
          {formatRecoveryLabel && onRemoveCondition
            ? recoveryHints.map((hint) => (
                <Button
                  key={hint.condition.id}
                  variant="secondary"
                  size="xs"
                  onClick={() => onRemoveCondition(hint.condition.id)}
                >
                  {formatRecoveryLabel(hint)}
                </Button>
              ))
            : null}
          {onClearAll && clearAllLabel ? (
            <Button variant="ghost" size="xs" onClick={onClearAll}>
              {clearAllLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
