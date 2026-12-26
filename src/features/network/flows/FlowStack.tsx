import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpFromLine, Cable, ChevronLeft, Crosshair, Globe, ListFilter, Network, SlidersHorizontal, X } from "lucide-react";
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { consumeControlEscape } from "@/components/ui/control-popover";
import { ToastActionHost } from "@/components/ui/toast";
import "./flow-panel.css";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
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
  const origins = useRef<(HTMLElement | null)[]>([]);
  const push: OpenView = (view) => {
    const current = document.activeElement;
    origins.current.push(current instanceof HTMLElement ? current : null);
    setStack((prev) => [...prev, view]);
  };
  const [session, setSession] = useState(0);
  const open: OpenView = (view) => {
    const origin = document.activeElement;
    origins.current = [origin instanceof HTMLElement ? origin : null];
    setSession((value) => value + 1);
    setStack([view]);
  };
  function pop(depth = stack.length - 1) {
    const [origin] = origins.current.splice(depth);
    setStack((prev) => prev.slice(0, depth));
    requestAnimationFrame(() => {
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    });
  }
  return { stack, session, open, push, back: () => pop(), close: () => pop(0), pop };
}

const icons = {
  rules: ListFilter, dns: Globe, destination: Network, exit: Cable, exits: Cable,
  config: SlidersHorizontal, probe: Crosshair, cake: ArrowUpFromLine,
};
const PageContext = createContext<{ active: boolean; view: FlowView["view"]; back?: () => void }>({ active: true, view: "rules" });

export function FlowStack({ navigation, children }: {
  navigation: ReturnType<typeof useFlowStack>;
  children: (view: FlowView) => ReactNode;
}) {
  const { stack, session, back, close } = navigation;
  const sheet = useMediaQuery("(max-width: 1023px)");
  const viewport = useVisualViewportBounds<HTMLDivElement>();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (stack.length) ref.current?.focus({ preventScroll: true });
  }, [stack.length, session]);

  return <Dialog.Root modal={sheet} open={stack.length > 0} onOpenChange={(open) => { if (!open) close(); }}>
    <Dialog.Portal>
      {sheet && <Dialog.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-40 glass-veil" />}
      <Dialog.Content ref={(node) => { ref.current = node; return viewport(node); }}
        data-slot="flow-panel" onInteractOutside={(event) => { if (!sheet) event.preventDefault(); }}
        data-flow-view={stack.at(-1)?.view}
        aria-describedby={undefined} onCloseAutoFocus={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => { event.preventDefault(); ref.current?.focus(); }}
        onEscapeKeyDown={(event) => {
          consumeControlEscape(ref.current, event);
          if (!event.defaultPrevented && stack.length > 1) { event.preventDefault(); back(); }
        }}
        className="fixed z-50 flex flex-col overflow-hidden glass-surface text-ink shadow-overlay outline-none max-lg:inset-x-0 max-lg:bottom-[var(--panel-viewport-bottom,0px)] max-lg:h-[var(--panel-viewport-height,100dvh)] max-lg:rounded-t-drawer lg:top-[calc(6.25rem+var(--notice-height,0px))] lg:right-3 lg:bottom-[calc(.75rem+var(--terminal-bottom,0px))] lg:rounded-drawer lg:border lg:border-hairline max-md:[&_[data-slot=button]]:min-h-11 max-md:[&_[data-slot=button]]:min-w-11 max-md:[&_[data-slot=workbench-view-tabs]_button]:min-h-11 max-md:[&_[data-slot=select-menu]_button]:min-h-11 max-md:[&_[data-guide]]:min-h-11">
        {stack.map((view, index) => {
          const active = index === stack.length - 1;
          // Keep each frame mounted with its own scroll container and draft.
          return <div key={`${session}-${index}`} data-active={active} hidden={!active} className={active ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <PageContext.Provider value={{ active, view: view.view, back: index ? back : undefined }}>
              {children(view)}
            </PageContext.Provider>
          </div>;
        })}
        <ToastActionHost />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function FlowPage({ title, description, children, footer, tools }: {
  title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; tools?: ReactNode;
}) {
  const { t } = useTranslation();
  const { active, back, view } = useContext(PageContext);
  const Icon = icons[view];
  return <>
    <header className="flex shrink-0 items-center gap-2 border-b border-hairline px-3 py-2 md:gap-3 md:px-4 md:py-3">
      {back && <button type="button" data-action="flow-back" onClick={back}
        className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-control pr-2 text-sm text-muted hover:bg-surface-subtle hover:text-ink md:min-h-8">
        <ChevronLeft className="size-4" />{t("networkFlows.ui.back")}
      </button>}
      {!back && <span className="grid size-8 shrink-0 place-items-center rounded-control bg-accent-soft text-accent"><Icon className="size-4" aria-hidden="true" /></span>}
      <div className="min-w-0 flex-1">
        {active && <Dialog.Title className="text-base font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</Dialog.Title>}
        {description && <p className="mt-1 text-xs leading-5 text-muted">{description}</p>}
      </div>
      {tools}
      <Dialog.Close aria-label={t("networkFlows.inspector.dismiss")} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink md:size-8"><X className="size-4" /></Dialog.Close>
    </header>
    <div data-slot="flow-page-body" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [overflow-wrap:anywhere] md:px-4 md:py-4">{children}</div>
    {footer && <div data-slot="dialog-footer" className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-4 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] md:px-6">{footer}</div>}
  </>;
}
