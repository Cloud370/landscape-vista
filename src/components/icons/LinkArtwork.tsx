import type { LinkMediaKind } from "@/lib/domain/overview";

export function LinkArtwork({
  media,
  className = "h-4 w-4",
}: {
  media: LinkMediaKind;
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
      {media === "ethernet" ? (
        <>
          <path d="M2.5 4h15v11h-5v2h-5v-2h-5Z" stroke="var(--vista-text-primary)" strokeLinejoin="round" strokeWidth="1.4" />
          <path d="M6 4v4m2.7-4v4m2.6-4v4M14 4v4" stroke="var(--vista-accent)" strokeWidth="1.3" />
        </>
      ) : media === "fiber" ? (
        <>
          <circle
            cx="10"
            cy="10"
            r="6.85"
            fill="var(--vista-accent)"
            fillOpacity="0.1"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
          />
          <ellipse
            cx="10"
            cy="10"
            rx="3.1"
            ry="6.85"
            stroke="var(--vista-accent)"
            strokeWidth="1.35"
          />
          <path
            d="M3.5 10H16.5"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </>
      ) : media === "cellular" ? (
        <>
          <circle cx="10" cy="8" r="2.75" fill="var(--vista-accent)" fillOpacity="0.12" />
          <path
            d="M10 16.75V9.5M7.25 16.75H12.75"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <circle cx="10" cy="8" r="1.2" fill="var(--vista-accent)" />
          <path
            d="M6.75 11A4.4 4.4 0 0 1 6.75 5M13.25 5A4.4 4.4 0 0 1 13.25 11"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <path
            d="M4.25 14.5L10 4.75L15.75 14.5H4.25Z"
            fill="var(--vista-accent)"
            fillOpacity="0.12"
            stroke="var(--vista-text-primary)"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7.25 16.5H12.75"
            stroke="var(--vista-accent)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}
