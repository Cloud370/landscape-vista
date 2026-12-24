export function VistaLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8.6 15.75L13.1 6.25C13.35 5.75 14.05 5.75 14.3 6.25L18.1 14.95C18.3 15.4 17.98 15.75 17.5 15.75H8.6Z"
        fill="var(--vista-accent)"
        fillOpacity="0.14"
        stroke="var(--vista-accent)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2.5 15.75C2.02 15.75 1.7 15.4 1.9 14.95L6.7 6.95C6.95 6.5 7.6 6.5 7.85 6.95L12.65 14.95C12.85 15.4 12.53 15.75 12.05 15.75H2.5Z"
        fill="var(--vista-surface)"
        stroke="var(--vista-text-primary)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
