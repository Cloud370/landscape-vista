import type { SVGProps } from "react";

export function TerminalIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="2.75" y="4.25" width="18.5" height="15.5" rx="3" />
      <path d="m7.5 9 3 3-3 3m5.5 0h3.5" />
    </svg>
  );
}
