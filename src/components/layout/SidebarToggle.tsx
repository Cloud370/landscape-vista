import { PanelLeftClose, PanelLeftDashed, PanelLeftOpen } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { nextSidebarMode, SIDEBAR_ID, type SidebarMode } from "./sidebar-size";

export function SidebarToggle({ mode, onChange, buttonRef }: {
  mode: SidebarMode;
  buttonRef: Ref<HTMLButtonElement>;
  onChange: (mode: SidebarMode) => void;
}) {
  const { t } = useTranslation();
  const next = nextSidebarMode[mode];
  const label = t(`sidebar.mode.${next}`);
  const Icon = mode === "hidden" ? PanelLeftOpen : mode === "rail" ? PanelLeftDashed : PanelLeftClose;

  return (
    <Tooltip content={label} side={mode === "hidden" ? "bottom" : "right"}>
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="icon"
        data-slot="sidebar-toggle"
        aria-label={label}
        aria-controls={SIDEBAR_ID}
        aria-expanded={mode !== "hidden"}
        onClick={() => onChange(next)}
      >
        <Icon className="size-4" strokeWidth={1.6} aria-hidden="true" />
      </Button>
    </Tooltip>
  );
}
