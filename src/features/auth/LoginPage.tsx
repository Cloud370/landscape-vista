import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import {
  ArrowRight, CircleAlert, CircleHelp, Info, LoaderCircle, LockKeyhole, Monitor, Server,
  ShieldCheck, UserRound,
} from "lucide-react";
import { VistaLogo } from "@/components/icons/VistaLogo";
import { Button } from "@/components/ui/button";
import { positionGuide } from "@/components/ui/guide-navigation";
import { Input, PasswordInput } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { AppearancePanel } from "@/features/appearance/AppearancePanel";
import { signIn, type LoginError } from "@/lib/api/auth";
import { useSession } from "@/lib/api/session";
import { loginDestination } from "./RequireAuth";

const DemoLogin = __VISTA_MOCK__ ? lazy(() => import("@/dev/DemoLogin")) : null;

function LoginHelp() {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        popoverTarget="login-help"
        className="flex min-h-8 cursor-pointer items-center gap-1.5 rounded-badge text-muted outline-accent hover:text-ink focus-visible:outline-2"
      >
        <CircleHelp className="size-3.5" strokeWidth={1.6} />
        {t("auth.help")}
      </button>
      <div
        id="login-help"
        popover="auto"
        className="vista-guide fixed inset-auto m-0 w-[min(18rem,100vw-1.5rem)] overflow-y-auto rounded-card border border-hairline glass-surface p-3.5 text-left text-xs leading-5 text-muted shadow-float"
        onToggle={(event) => {
          const panel = event.currentTarget;
          if (trigger.current && panel.matches(":popover-open")) positionGuide(trigger.current, panel);
        }}
      >
        <p className="mb-1 font-medium text-ink">{t("auth.defaultAccount")}</p>
        <p>{t("auth.lockoutHelp")}</p>
      </div>
    </>
  );
}

function ConnectionNote() {
  const { t } = useTranslation();
  const secure = window.location.protocol === "https:";
  const local = import.meta.env.DEV && ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);
  const Icon = __VISTA_MOCK__ || local ? Monitor : secure ? ShieldCheck : CircleAlert;
  const label = __VISTA_MOCK__ ? "auth.demoConnection" : local ? "auth.localProxy" : secure ? "auth.secure" : "auth.insecure";
  return (
    <footer className="mt-5 flex items-center justify-center gap-1.5 text-xs text-hint">
      <Icon className="size-3.5 shrink-0" strokeWidth={1.6} />
      {t(label)}
    </footer>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const { search } = useLocation();
  const navigate = useNavigate();
  const { notify, dismiss } = useToast();
  const { isAuthenticated, notice } = useSession();
  const destination = loginDestination(search);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState<LoginError | null>(null);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    dismiss();
    return () => request.current?.abort();
  }, [dismiss]);

  if (!__VISTA_MOCK__ && isAuthenticated) return <Navigate to={destination} replace />;

  function edit() {
    setEdited(true);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    edit();
    const fields = new FormData(event.currentTarget);
    const account = String(fields.get("username"));
    const failure = await signIn(account, String(fields.get("password")), controller.signal);
    if (controller.signal.aborted) return;
    request.current = null;
    setPending(false);
    if (failure) {
      setError(failure);
      return;
    }
    notify(t("auth.welcome", { username: account }), "success");
    if (__VISTA_MOCK__) void navigate(destination, { replace: true });
  }

  const status = error ?? (edited ? null : notice);
  const StatusIcon = error ? CircleAlert : Info;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-hairline glass-surface px-4 md:px-5">
        <div className="flex items-center gap-2">
          <VistaLogo />
          <span className="text-sm font-semibold tracking-tight">{t("brand.name")}</span>
        </div>
        <AppearancePanel divider={false} />
      </header>

      <main className="relative isolate grid flex-1 place-items-center px-4 py-6">
        <div aria-hidden="true" className="vista-graticule pointer-events-none fixed inset-0 -z-10" />
        <div className="w-full min-w-0 max-w-[24.75rem]">
          <section aria-labelledby="login-title" className="rounded-drawer border border-hairline bg-surface px-6 pt-6 pb-4 shadow-float sm:px-7 sm:pt-7">
            <div className="mb-6 min-w-0 space-y-1.5">
              <h1 id="login-title" className="text-[1.375rem] leading-8 font-semibold tracking-tight">
                {t("auth.title")}
              </h1>
              <p className="flex items-center gap-1.5 text-muted">
                <Server className="size-3.5 shrink-0" strokeWidth={1.6} />
                <bdi dir="ltr" className="font-mono text-[13px] [overflow-wrap:anywhere]">{window.location.host}</bdi>
              </p>
            </div>

            <form method="post" onSubmit={submit} onChange={edit} aria-labelledby="login-title" aria-busy={pending}>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="username" className="block text-[13px] font-medium">{t("auth.username")}</label>
                  <Input
                    id="username" name="username" autoComplete="username" required
                    autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    value={username} onChange={(e) => setUsername(e.target.value)} readOnly={pending}
                    leading={<UserRound className="size-4 shrink-0" strokeWidth={1.6} />}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="password" className="block text-[13px] font-medium">{t("auth.password")}</label>
                  <PasswordInput
                    id="password" name="password" autoComplete="current-password" required
                    value={password} onChange={(e) => setPassword(e.target.value)} readOnly={pending}
                    aria-invalid={error === "invalidCredentials"} aria-describedby={status ? "login-status" : undefined}
                    leading={<LockKeyhole className="size-4 shrink-0" strokeWidth={1.6} />}
                  />
                </div>
              </div>
              {status && (
                <div
                  data-slot="form-notice" id="login-status" role={error ? "alert" : "status"}
                  className={`mt-3 flex items-start gap-1.5 text-xs leading-5 ${error ? "text-danger" : "text-muted"}`}
                >
                  <StatusIcon className="mt-[3px] size-3.5 shrink-0" strokeWidth={1.8} />
                  {t(`auth.${status}`)}
                </div>
              )}
              <Button type="submit" variant="primary" size="lg" disabled={pending} className="mt-6 w-full">
                {pending && <LoaderCircle className="size-4 motion-safe:animate-spin" />}
                {t(pending ? "auth.signingIn" : "auth.signIn")}
                {!pending && <ArrowRight className="size-4" strokeWidth={1.8} />}
              </Button>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 text-xs">
              <LoginHelp />
              {DemoLogin && (
                <Suspense fallback={null}>
                  <DemoLogin disabled={pending} onFill={(user, pass) => {
                    edit();
                    setUsername(user);
                    setPassword(pass);
                  }} />
                </Suspense>
              )}
            </div>
          </section>
          <ConnectionNote />
        </div>
      </main>
    </div>
  );
}
