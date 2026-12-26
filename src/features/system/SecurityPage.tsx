import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Monitor, UserRound } from "lucide-react";
import { SectionPage } from "@/components/layout/SectionSubNav";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/workbench-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, PasswordInput } from "@/components/ui/input";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { useToast } from "@/components/ui/toast";
import { SignOutControl } from "@/features/auth/SignOutControl";
import { sessionManager, useSession } from "@/lib/api/session";
import { updateRouterPassword } from "@/lib/api/system-config";
import { useRouterSystem } from "./useRouterSystemQuery";

function SessionCard() {
  const { t } = useTranslation();
  const { username } = useSession();
  const { info } = useRouterSystem();
  const connection = __VISTA_MOCK__ ? "auth.demoConnection" : window.location.protocol === "https:" ? "auth.secure" : "auth.insecure";
  return (
    <Card padding="none" data-slot="current-session">
      <CardHeader actions={<SignOutControl variant="button" />}>
        <CardTitle icon={UserRound}>
          <GuideHoverCard
            topic="systemSessionSecurity"
            facts={[
              ...(username ? [{ label: t("security.admin"), value: username }] : []),
              { label: t("about.hostname"), value: info?.hostname ?? t("about.notReported") },
            ]}
          >
            {t("security.session")}
          </GuideHoverCard>
        </CardTitle>
      </CardHeader>
      <div className="grid divide-y divide-hairline lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <dl className="min-w-0 divide-y divide-hairline px-4 py-1 text-[13px] sm:px-5 sm:py-2">
          <KeyValueRow variant="status" label={t("security.admin")}>
            <bdi>{username}</bdi>
            <Badge variant="healthy" dot>{t("security.signedIn")}</Badge>
          </KeyValueRow>
          <KeyValueRow label={t("about.hostname")} mono>
            {info === undefined ? (
              <div role="status" aria-label={t("about.loading")}><Skeleton size="text" className="ml-auto w-24 max-w-full" /></div>
            ) : info?.hostname ?? t("about.notReported")}
          </KeyValueRow>
        </dl>
        <div className="flex min-w-0 flex-col justify-center gap-1.5 p-4 text-[13px] leading-5 sm:px-5">
          <p className="flex items-center gap-2 font-medium">
            <Monitor className="size-4 shrink-0 text-muted" strokeWidth={1.6} />{t(connection)}
          </p>
          <p className="text-muted">{t("security.sessionHint")}</p>
        </div>
      </div>
    </Card>
  );
}

const fields = [
  { name: "current_password", label: "security.current", autoComplete: "current-password" },
  { name: "new_password", label: "security.new", autoComplete: "new-password" },
  { name: "confirm_password", label: "security.confirm", autoComplete: "new-password" },
] as const;

function passwordError(error: unknown) {
  const failure = error as { issues?: string[]; errorId?: string } | null;
  switch (failure?.issues?.[0] ?? failure?.errorId) {
    case "current_password": return { field: "current_password", message: "security.required" };
    case "new_password": return { field: "new_password", message: "security.required" };
    case "auth.current_password_incorrect": return { field: "current_password", message: "security.incorrect" };
    case "auth.password_too_weak": return { field: "new_password", message: "security.weak" };
    case "auth.password_same_as_old": return { field: "new_password", message: "security.unchanged" };
    case "auth.password_mismatch": return { field: "confirm_password", message: "security.mismatch" };
    case "auth.password_managed_externally": return { field: null, message: "security.managed" };
    default: return { field: null, message: "security.failed" };
  }
}

function PasswordCard() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [error, setError] = useState<ReturnType<typeof passwordError> | null>(null);
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const generation = sessionManager.getGeneration();
    const data = new FormData(event.currentTarget);
    // Reset both the uncontrolled values and visibility toggles. Never cache mutation variables.
    event.currentTarget.reset();
    setRevision((value) => value + 1);
    setPending(true);
    setError(null);
    const result = await updateRouterPassword({
      current_password: String(data.get("current_password") ?? ""),
      new_password: String(data.get("new_password") ?? ""),
      confirm_password: String(data.get("confirm_password") ?? ""),
    });
    setPending(false);
    if (sessionManager.getGeneration() !== generation) return;
    if (result.kind === "success") notify(t(__VISTA_MOCK__ ? "security.demoUpdated" : "security.updated"), "success");
    else setError(passwordError(result.error));
  }

  return (
    <Card padding="none" data-slot="password-change">
      <CardHeader>
        <CardTitle icon={KeyRound}>
          <GuideHoverCard topic="systemSessionSecurity" facts={[]}>
            {t("security.change")}
          </GuideHoverCard>
        </CardTitle>
      </CardHeader>
      <form method="post" noValidate onSubmit={submit} aria-busy={pending} className="min-w-0">
        <div className="grid min-w-0 gap-4 p-4 sm:p-5">
          <div key={revision} className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
            {fields.map(({ name, label, autoComplete }) => {
              const invalid = error?.field === name;
              const describedBy = [invalid && `${name}-error`, name === "new_password" && "password-rules"].filter(Boolean).join(" ");
              return (
                <div key={name} className={name === "current_password" ? "sm:col-span-2" : undefined}>
                  <FormField htmlFor={name} label={t(label)} error={invalid ? t(error.message) : undefined}>
                    <PasswordInput id={name} name={name} autoComplete={autoComplete} required disabled={pending}
                      aria-invalid={invalid} aria-describedby={describedBy || undefined}
                      onChange={() => setError((current) => current?.field === name ? null : current)} />
                    {name === "new_password" ? (
                      <p id="password-rules" className="text-xs leading-5 text-muted">{t("security.rules")}</p>
                    ) : null}
                  </FormField>
                </div>
              );
            })}
          </div>
          {error && !error.field && <FormError>{t(error.message)}</FormError>}
        </div>
        <div data-slot="card-footer" className="flex justify-end border-t border-hairline px-4 py-3 sm:px-5">
          <Button type="submit" variant="primary" disabled={pending}>
            {t(pending ? "security.saving" : "security.save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function SecurityPage() {
  return (
    <SectionPage>
      <SessionCard />
      <PasswordCard />
    </SectionPage>
  );
}
