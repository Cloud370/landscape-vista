import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Tooltip } from "./tooltip";

export function RefreshButton({ label, action, onRefresh, disabled = false }: {
  label: string;
  action?: string;
  onRefresh: () => Promise<unknown>;
  disabled?: boolean;
}) {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Tooltip content={label}>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} data-action={action} disabled={disabled || refreshing}
        onClick={async () => {
          setRefreshing(true);
          try { await onRefresh(); }
          finally { setRefreshing(false); }
        }}>
        <RefreshCw className={cn("size-3.5", refreshing && "motion-safe:animate-spin")} aria-hidden="true" />
      </Button>
    </Tooltip>
  );
}
