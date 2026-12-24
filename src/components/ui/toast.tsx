import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useTranslation } from "react-i18next";

const tones = {
  info: { Icon: Info, color: "text-accent" },
  success: { Icon: CircleCheck, color: "text-healthy" },
  error: { Icon: CircleAlert, color: "text-danger" },
};
type Tone = keyof typeof tones;
type Notice = { message: string; tone: Tone };
type Notify = (message: string, tone?: Tone) => void;
const ToastContext = createContext<{ notify: Notify; dismiss: () => void } | null>(null);

export function useToast() {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error("useToast requires a ToastProvider");
  return toast;
}

// A single, replaceable status message keeps repeated actions from stacking over the workspace.
export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const notify = useCallback<Notify>((message, tone = "info") => setNotice({ message, tone }), []);
  const dismiss = useCallback(() => {
    setNotice(null);
    setHovered(false);
    setFocused(false);
  }, []);
  const toast = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  useEffect(() => {
    if (!notice || hovered || focused) return;
    const timer = window.setTimeout(dismiss, notice.tone === "error" ? 6500 : 3500);
    return () => window.clearTimeout(timer);
  }, [notice, hovered, focused, dismiss]);

  const { Icon, color } = tones[notice?.tone ?? "info"];
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div data-slot="toaster" className="pointer-events-none fixed inset-x-3 top-14 z-[60] flex justify-center 2xl:top-1">
        {notice && (
          <div
            data-slot="toast"
            className="pointer-events-auto flex max-w-sm items-center gap-2 rounded-card border border-hairline glass-surface py-1.5 pr-1.5 pl-3 text-[13px] text-ink shadow-float"
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          >
            <Icon className={`size-4 shrink-0 ${color}`} strokeWidth={1.8} aria-hidden="true" />
            <span role={notice.tone === "error" ? "alert" : "status"} className="min-w-0 [overflow-wrap:anywhere]">
              {notice.message}
            </span>
            <button
              type="button"
              onClick={dismiss}
              aria-label={t("forms.dismiss")}
              className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-badge text-muted outline-accent hover:bg-surface-subtle hover:text-ink focus-visible:outline-2"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
