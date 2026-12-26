import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { consumeControlEscape } from "@/components/ui/control-popover";
import { ToastActionHost } from "@/components/ui/toast";
import "./flow-panel.css";
import { useVisualViewportBounds } from "@/lib/hooks/useVisualViewportBounds";
import type { FlowDnsRule, RuleScope } from "./flow-directory-model";
import type { DstIpRuleConfig, FlowRuleConfig } from "./flows-workbench-model";

export type FlowView =
  | { view: "rules"; scope: RuleScope }
  | { view: "exit"; id: number }
  | { view: "probe"; id?: number }
  | { view: "exits" }
  | { view: "cake"; exitKey: string }
  | { view: "config"; flow: FlowRuleConfig | null; id?: number }
  | { view: "dns"; id: number; rule?: FlowDnsRule; target?: number }
  | { view: "destination"; id: number; rule?: DstIpRuleConfig; target?: number };

export type OpenView = (view: FlowView) => void;

export function useFlowStack() {
  const [stack, setStack] = useState<FlowView[]>([]);
  const current = useRef<FlowView[]>([]);
  function update(pages: FlowView[]) {
    current.current = pages;
    setStack(pages);
  }
  const origins = useRef<(HTMLElement | null)[]>([]);
  const push: OpenView = (view) => {
    const origin = document.activeElement;
    origins.current.push(origin instanceof HTMLElement ? origin : null);
    update([...current.current, view]);
  };
  const [session, setSession] = useState(0);
  const open: OpenView = (view) => {
    const origin = document.activeElement;
    origins.current = [origin instanceof HTMLElement ? origin : null];
    setSession((value) => value + 1);
    update([view]);
  };
  function pop(depth: number) {
    if (depth < 0 || depth >= current.current.length) return;
    const [origin] = origins.current.splice(depth);
    update(current.current.slice(0, depth));
    requestAnimationFrame(() => {
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    });
  }
  const isTop = (view: FlowView) => current.current.at(-1) === view;
  function back(origin?: FlowView) {
    if (!origin || isTop(origin)) pop(current.current.length - 1);
  }
  return { stack, session, open, push, back, close: () => pop(0), isTop };
}

const PageContext = createContext<{ active: boolean; parent?: FlowView["view"]; back?: () => void }>({ active: true });

export function FlowStack({ navigation, sheet, covered, children }: {
  navigation: ReturnType<typeof useFlowStack>;
  sheet: boolean;
  covered: boolean;
  children: (view: FlowView) => ReactNode;
}) {
  const { stack, session, back, close } = navigation;
  // Radix retains the portal through its exit animation.
  const [previous, setPrevious] = useState(stack);
  if (stack.length && previous !== stack) setPrevious(stack);
  const pages = stack.length ? stack : previous;
  const viewport = useVisualViewportBounds<HTMLDivElement>();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (stack.length && !covered) ref.current?.focus({ preventScroll: true });
  }, [stack.length, session, covered]);

  const modalSheet = sheet && !covered && stack.length > 0;
  useLayoutEffect(() => {
    if (!modalSheet) return;
    const background = document.querySelector<HTMLElement>('[data-slot="terminal-workspace"]');
    const wasInert = background?.inert ?? false;
    if (background) background.inert = true;
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
    return () => { if (background) background.inert = wasInert; };
  }, [modalSheet]);

  return <Dialog.Root modal={false} open={stack.length > 0} onOpenChange={(open) => { if (!open) close(); }}>
    <Dialog.Portal>
      {modalSheet &&
        <div data-slot="dialog-overlay" aria-hidden="true" className="fixed inset-0 z-40 glass-veil" onClick={close} />}
      <Dialog.Content ref={(node) => { ref.current = node; return viewport(node); }}
        data-slot="flow-panel" data-flow-sheet={sheet} hidden={covered} inert={covered}
        aria-modal={modalSheet || undefined}
        onInteractOutside={(event) => event.preventDefault()}
        data-flow-view={stack.at(-1)?.view}
        aria-describedby={undefined} onCloseAutoFocus={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => { event.preventDefault(); ref.current?.focus(); }}
        onEscapeKeyDown={(event) => {
          if (covered) { event.preventDefault(); return; }
          consumeControlEscape(ref.current, event);
          if (!event.defaultPrevented && stack.length > 1) { event.preventDefault(); back(); }
        }}
        className={cn("fixed z-50 flex flex-col overflow-hidden glass-surface text-ink outline-none max-md:[&_[data-slot=button]]:min-h-11 max-md:[&_[data-slot=button]]:min-w-11 max-md:[&_[data-slot=workbench-view-tabs]_button]:min-h-11 max-md:[&_[data-slot=select-menu]_button]:min-h-11 max-md:[&_[data-guide]]:min-h-11",
          sheet ? "inset-x-0 bottom-[var(--panel-viewport-bottom,0px)] h-[var(--panel-viewport-height,100dvh)] rounded-t-drawer shadow-overlay"
            : "rounded-drawer border border-hairline shadow-float ring-1 ring-inset ring-glass-edge")}>
        {pages.map((view, index) => {
          const active = index === pages.length - 1;
          // Keep each frame mounted with its own scroll container and draft.
          return <div key={`${session}-${index}`} data-active={active} hidden={!active} className={active ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <PageContext.Provider value={{ active, parent: pages[index - 1]?.view, back: index ? () => back(view) : undefined }}>
              {children(view)}
            </PageContext.Provider>
          </div>;
        })}
        <ToastActionHost />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function FlowPage({ title, description, children, footer, tools, eyebrow, flowId }: {
  title: ReactNode; eyebrow?: string; flowId?: number; description?: ReactNode; children: ReactNode; footer?: ReactNode; tools?: ReactNode;
}) {
  const { t } = useTranslation();
  const { active, back, parent } = useContext(PageContext);
  const caption = eyebrow ?? (parent === "rules" ? t("networkFlows.ui.rulesHeading")
    : parent === "probe" ? t("networkFlows.workbench.verdictProbe") : undefined);
  return <>
    <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-hairline/70 px-5 py-3">
      {back && <button type="button" data-action="flow-back" onClick={back}
        className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-control pr-2 text-sm text-muted hover:bg-surface-subtle hover:text-ink md:min-h-8">
        <ChevronLeft className="size-4" />{t("networkFlows.ui.back")}
      </button>}
      <div className="min-w-0 flex-1">
        {caption && <div className="truncate text-[11px] leading-4 text-hint">{caption}</div>}
        {active && <Dialog.Title className="flex items-baseline gap-2 text-[15px] leading-[22px] font-semibold">
          <span className="truncate">{title}</span>
          {flowId != null && <Tooltip content={t("networkFlows.flowModal.flowIdLocked")}>
            <span tabIndex={0} className="font-mono text-xs font-normal text-hint">{`#${flowId}`}</span>
          </Tooltip>}
        </Dialog.Title>}
        {description && <Tooltip content={description}><p tabIndex={0} className="truncate text-xs leading-5 text-muted">{description}</p></Tooltip>}
      </div>
      {tools}
      <Dialog.Close aria-label={t("networkFlows.inspector.dismiss")} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink md:size-8"><X className="size-4" /></Dialog.Close>
    </header>
    <div data-slot="flow-page-body" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 [overflow-wrap:anywhere]">{children}</div>
    {footer && <div data-slot="dialog-footer" className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline/70 px-5 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
  </>;
}
