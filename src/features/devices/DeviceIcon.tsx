import {
  Box,
  Camera,
  Cpu,
  Network,
  Plug,
  Printer,
  Server,
  Speaker,
  Tablet,
  Wifi,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Tooltip } from "@/components/ui/tooltip";
import type { DeviceIconPreset, EnrolledDeviceIcon } from "@/lib/domain/devices";
import { cn } from "@/lib/utils";

const DEVICE_ICON_PRESETS: readonly DeviceIconPreset[] = [
  "generic",
  "desktop",
  "laptop",
  "smartphone",
  "tablet",
  "tv",
  "nas",
  "server",
  "router",
  "switch",
  "access_point",
  "virtual_machine",
  "container",
  "speaker",
  "camera",
  "appliance",
  "printer",
  "gamepad",
] as const;

function sanitizeUploadedPng(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    return trimmed;
  }
  if (/^[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    return `data:image/png;base64,${trimmed.replace(/\s+/g, "")}`;
  }
  return null;
}

function NeutralGenericDeviceSvg({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="3.5"
        y="4.25"
        width="13"
        height="11.5"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle cx="10" cy="10" r="1.75" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

function renderPresetIcon(preset: DeviceIconPreset, className: string) {
  switch (preset) {
    case "desktop":
      return <DeviceArtwork kind="desktop" className={className} />;
    case "laptop":
      return <DeviceArtwork kind="laptop" className={className} />;
    case "smartphone":
      return <DeviceArtwork kind="phone" className={className} />;
    case "tv":
      return <DeviceArtwork kind="tv" className={className} />;
    case "nas":
      return <DeviceArtwork kind="nas" className={className} />;
    case "router":
      return <DeviceArtwork kind="router" className={className} />;
    case "gamepad":
      return <DeviceArtwork kind="console" className={className} />;
    case "tablet":
      return <Tablet className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "switch":
      return <Network className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "access_point":
      return <Wifi className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "server":
      return <Server className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "virtual_machine":
      return <Cpu className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "container":
      return <Box className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "speaker":
      return <Speaker className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "camera":
      return <Camera className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "appliance":
      return <Plug className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "printer":
      return <Printer className={className} strokeWidth={1.55} aria-hidden="true" />;
    case "generic":
    default:
      return <NeutralGenericDeviceSvg className={className} />;
  }
}

/**
 * Renders only an explicitly enrolled device icon; falls back to a neutral generic
 * icon without fabricating device types or vendors from hostnames.
 */
export function DeviceIcon({
  icon,
  className = "size-4",
}: {
  icon?: EnrolledDeviceIcon | null;
  className?: string;
}) {
  if (icon?.t === "uploaded") {
    const src = sanitizeUploadedPng(icon.png_base64);
    if (src) {
      return <img src={src} alt="" className={cn("rounded-[3px] object-contain", className)} />;
    }
  }
  if (icon?.t === "preset" && icon.name && icon.name !== "generic") {
    return renderPresetIcon(icon.name, cn("text-ink", className));
  }
  return <NeutralGenericDeviceSvg className={cn("text-muted", className)} />;
}

export function DeviceIconPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: EnrolledDeviceIcon | null | undefined;
  onChange: (next: EnrolledDeviceIcon) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const activePreset: DeviceIconPreset | null =
    value?.t === "uploaded" ? null : (value?.name ?? "generic");

  return (
    <div className="space-y-2">
      {value?.t === "uploaded" ? (
        <div className="flex items-center gap-2 rounded-control border border-hairline bg-surface-subtle/60 px-2.5 py-1.5 text-xs text-muted">
          <DeviceIcon icon={value} className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{t("devices.modal.form.iconUploadedNotice")}</span>
        </div>
      ) : null}

      <div
        role="radiogroup"
        aria-label={t("devices.modal.form.icon")}
        className="grid grid-cols-6 gap-1.5 sm:grid-cols-9"
      >
        {DEVICE_ICON_PRESETS.map((preset) => {
          const selected = activePreset === preset;
          const label = t(`devices.icons.${preset}`);
          return (
            <Tooltip key={preset} content={label}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label}
                disabled={disabled}
                onClick={() => onChange({ t: "preset", name: preset })}
                className={cn(
                  "flex h-8 cursor-pointer items-center justify-center rounded-control border transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
                  selected
                    ? "border-accent/40 bg-accent-soft text-accent"
                    : "border-hairline bg-surface text-muted hover:bg-surface-subtle hover:text-ink",
                )}
              >
                {renderPresetIcon(preset, "size-4")}
              </button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
