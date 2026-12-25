import type { DeviceKind } from "@/lib/domain/overview";

export function DeviceArtwork({
  kind,
  className = "h-4 w-4",
}: {
  kind: DeviceKind;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {kind === "tv" ? (
        <>
          <rect
            x="2.25"
            y="3.75"
            width="15.5"
            height="10"
            rx="1.5"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M7 16.5H13M10 13.75V16.5"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : kind === "laptop" ? (
        <>
          <rect
            x="3.25"
            y="4.25"
            width="13.5"
            height="9.25"
            rx="1.5"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M1.75 15.75H18.25"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : kind === "phone" ? (
        <>
          <rect
            x="5.75"
            y="2.25"
            width="8.5"
            height="15.5"
            rx="1.75"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M8.75 4.75H11.25"
            stroke="var(--vista-text-secondary)"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <circle cx="10" cy="15.25" r="0.7" fill="var(--vista-text-primary)" />
        </>
      ) : kind === "nas" ? (
        <>
          <rect
            x="3.75"
            y="3"
            width="12.5"
            height="14"
            rx="1.5"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M8 3V17M12 3V17"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.2"
            strokeOpacity="0.4"
          />
          <circle cx="5.9" cy="6.25" r="0.75" fill="var(--vista-text-primary)" />
          <circle cx="5.9" cy="9.25" r="0.75" fill="var(--vista-text-secondary)" />
        </>
      ) : kind === "desktop" ? (
        <>
          <rect
            x="2.5"
            y="3.5"
            width="15"
            height="10"
            rx="1.5"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M8.25 13.5V16.5M11.75 13.5V16.5M6.5 16.5H13.5"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : kind === "console" ? (
        <>
          <rect
            x="2.5"
            y="5.75"
            width="15"
            height="8.75"
            rx="2.75"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M5.75 10.1H8.5M7.12 8.75V11.5"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <circle cx="12.75" cy="9.25" r="0.75" fill="var(--vista-accent)" />
          <circle cx="14.5" cy="11" r="0.75" fill="var(--vista-text-primary)" />
        </>
      ) : kind === "router" ? (
        <>
          <rect
            x="2.25"
            y="10"
            width="15.5"
            height="6.25"
            rx="1.5"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M5.5 10V5.25M14.5 10V5.25"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <circle cx="5.5" cy="13.1" r="0.75" fill="var(--vista-text-primary)" />
          <circle cx="8.25" cy="13.1" r="0.75" fill="var(--vista-text-secondary)" />
          <path
            d="M12.25 13.1H15"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <rect
            x="4"
            y="4"
            width="12"
            height="12"
            rx="2"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <circle cx="10" cy="10" r="2" stroke="var(--vista-accent)" strokeWidth="1.4" />
        </>
      )}
    </svg>
  );
}
