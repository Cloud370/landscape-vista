import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const ledgerText = {
  name: "text-[13px] font-medium text-ink",
  detail: "text-xs font-normal text-muted",
  reading: "font-mono text-xs font-normal tabular-nums text-ink/85",
  secondaryReading: "font-mono text-xs font-normal tabular-nums text-muted",
} as const;

export const ledgerHeaderClass = "h-9 border-b border-hairline bg-surface text-[11px] font-medium text-hint";
export const ledgerRowClass = "min-h-13 border-b border-hairline hover:bg-surface-subtle/50";

const tableCells = "align-middle [&:first-child]:pl-4 [&:last-child]:pr-4 sm:[&:first-child]:pl-5 sm:[&:last-child]:pr-5";

export function Table({ className, ...props }: ComponentProps<"table">) {
  return <table data-slot="table" className={cn("w-full border-collapse text-left tabular-nums", className)} {...props} />;
}

export function TableHeader({ className, ...props }: ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn(ledgerHeaderClass, className)} {...props} />;
}

export function TableBody(props: ComponentProps<"tbody">) {
  return <tbody data-slot="table-body" {...props} />;
}

export function TableRow({ className, onClick, ...props }: ComponentProps<"tr">) {
  return <tr data-slot="table-row" data-ledger-row="" onClick={onClick}
    className={cn("h-13", ledgerRowClass, onClick && "cursor-pointer focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent", className)} {...props} />;
}

export function TableHead({ className, ...props }: ComponentProps<"th">) {
  return <th scope="col" data-slot="table-head" className={cn("px-2 font-medium whitespace-nowrap", tableCells, className)} {...props} />;
}

export function TableCell({ className, tone, ...props }: ComponentProps<"td"> & { tone?: keyof typeof ledgerText }) {
  return <td data-slot="table-cell" className={cn("px-2", tableCells, tone && ledgerText[tone], className)} {...props} />;
}
