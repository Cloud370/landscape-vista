import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { SwitchRow } from "@/components/ui/switch";
import { ModalDialog } from "@/components/ui/dialog";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useToast } from "@/components/ui/toast";
import { saveDnsUpstream } from "@/lib/api/dns";
import {
  defaultPortForUpstreamMode,
  parseIpListInput,
  type DnsUpstreamConfig,
  type DnsUpstreamModeKind,
} from "./dns-workbench-model";

interface DnsUpstreamModalProps {
  open: boolean;
  upstream: DnsUpstreamConfig | null;
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

interface UpstreamDraft {
  remark: string;
  modeKind: DnsUpstreamModeKind;
  ipsText: string;
  port: string;
  domain: string;
  httpEndpoint: string;
  bindAddr4: string;
  bindAddr6: string;
  enableIpValidation: boolean;
}

function buildUpstreamDraft(upstream: DnsUpstreamConfig | null): UpstreamDraft {
  if (!upstream) {
    return {
      remark: "",
      modeKind: "https",
      ipsText: "",
      port: "",
      domain: "",
      httpEndpoint: "/dns-query",
      bindAddr4: "",
      bindAddr6: "",
      enableIpValidation: false,
    };
  }
  const mode = upstream.mode;
  return {
    remark: upstream.remark,
    modeKind: mode.t,
    ipsText: upstream.ips.join(", "),
    port: upstream.port !== null && upstream.port !== undefined ? String(upstream.port) : "",
    domain: mode.t === "plaintext" ? "" : mode.domain,
    httpEndpoint: mode.t === "https" ? (mode.http_endpoint ?? "") : "",
    bindAddr4: upstream.bind_config?.bind_addr4 ?? "",
    bindAddr6: upstream.bind_config?.bind_addr6 ?? "",
    enableIpValidation: Boolean(upstream.enable_ip_validation),
  };
}

export function DnsUpstreamModal({
  open,
  upstream,
  onOpenChange,
  onReload,
}: DnsUpstreamModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const isEdit = Boolean(upstream?.id);

  const [snapshot, setSnapshot] = useState<DnsUpstreamConfig | null>(upstream);
  const [draft, setDraft] = useState<UpstreamDraft>(() => buildUpstreamDraft(upstream));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  const openKey = open ? (upstream?.id ?? "new") : null;
  const sessionRef = useEditorSession(openKey);
  const lastInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!openKey) {
      lastInitKeyRef.current = null;
      return;
    }
    if (lastInitKeyRef.current === openKey) return;
    lastInitKeyRef.current = openKey;
    setSnapshot(upstream);
    setDraft(buildUpstreamDraft(upstream));
    setFieldErrors({});
    setSubmitError(null);
    setSaving(false);
    setReloading(false);
  }, [openKey, upstream]);

  const modeOptions = useMemo<SegmentedOption<DnsUpstreamModeKind>[]>(
    () => [
      { value: "plaintext", label: t("networkDns.upstreams.protocolPlain") },
      { value: "tls", label: t("networkDns.upstreams.protocolDot") },
      { value: "quic", label: t("networkDns.upstreams.protocolDoq") },
      { value: "https", label: t("networkDns.upstreams.protocolDoh") },
    ],
    [t],
  );

  const needsDomain = draft.modeKind !== "plaintext";
  const defaultPort = defaultPortForUpstreamMode(draft.modeKind);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || reloading) return;
    setFieldErrors({});
    setSubmitError(null);

    const ips = parseIpListInput(draft.ipsText);
    const trimmedPort = draft.port.trim();
    const port = trimmedPort ? Number(trimmedPort) : null;
    const domain = draft.domain.trim();
    const httpEndpoint = draft.httpEndpoint.trim();
    const bindAddr4 = draft.bindAddr4.trim();
    const bindAddr6 = draft.bindAddr6.trim();

    const nextErrors: Partial<Record<string, string>> = {};
    if (ips.length === 0) {
      nextErrors.ips = t("networkDns.errors.invalidIps");
    }
    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      nextErrors.port = t("networkDns.errors.invalidPort");
    }
    if (needsDomain && !domain) {
      nextErrors.domain = t("networkDns.errors.invalidDomain");
    }
    if (draft.modeKind === "https" && httpEndpoint && !httpEndpoint.startsWith("/")) {
      nextErrors.http_endpoint = t("networkDns.errors.invalidEndpoint");
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const mode: DnsUpstreamConfig["mode"] =
      draft.modeKind === "plaintext"
        ? { t: "plaintext" }
        : draft.modeKind === "https"
          ? { t: "https", domain, http_endpoint: httpEndpoint || null }
          : { t: draft.modeKind, domain };

    const createBindConfig =
      bindAddr4 || bindAddr6
        ? {
            ...(bindAddr4 ? { bind_addr4: bindAddr4 } : {}),
            ...(bindAddr6 ? { bind_addr6: bindAddr6 } : {}),
          }
        : undefined;
    // Landscape's Rust Option<IpAddr> accepts null to clear a previously saved bind address,
    // while mergePreservingUnknown keeps the original string if a key is omitted (undefined).
    const editBindConfig =
      bindAddr4 || bindAddr6 || snapshot?.bind_config
        ? ({
            bind_addr4: bindAddr4 || null,
            bind_addr6: bindAddr6 || null,
          } as DnsUpstreamConfig["bind_config"])
        : undefined;

    const callSession = sessionRef.current;
    setSaving(true);
    const res = snapshot
      ? await saveDnsUpstream(snapshot, {
          remark: draft.remark.trim(),
          ips,
          port,
          mode,
          enable_ip_validation: draft.enableIpValidation,
          ...(editBindConfig ? { bind_config: editBindConfig } : {}),
        })
      : await saveDnsUpstream(null, {
          remark: draft.remark.trim(),
          ips,
          port,
          mode,
          enable_ip_validation: draft.enableIpValidation,
          ...(createBindConfig ? { bind_config: createBindConfig } : {}),
        });
    if (sessionRef.current !== callSession) return;
    setSaving(false);

    if (res.kind === "success") {
      const displayName = draft.remark.trim() || domain || ips[0] || "";
      notify(
        t(
          isEdit
            ? "networkDns.upstreamModal.savedToast"
            : "networkDns.upstreamModal.createdToast",
          { name: displayName },
        ),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (res.kind === "validation") {
      const issues =
        (res.error as { issues?: readonly string[]; errorId?: string } | undefined);
      const validation = issues?.issues ?? (issues?.errorId ? [issues.errorId] : []);
      const mapped: Partial<Record<string, string>> = {};
      for (const issue of validation) {
        if (issue.startsWith("ips")) mapped.ips = t("networkDns.errors.invalidIps");
        else if (issue.startsWith("port")) mapped.port = t("networkDns.errors.invalidPort");
        else if (issue.includes("domain")) mapped.domain = t("networkDns.errors.invalidDomain");
        else if (issue.includes("http_endpoint")) mapped.http_endpoint = t("networkDns.errors.invalidEndpoint");
        else if (issue.includes("bind_addr4")) mapped.bind_addr4 = t("networkDns.errors.invalidBindAddr4");
        else if (issue.includes("bind_addr6")) mapped.bind_addr6 = t("networkDns.errors.invalidBindAddr6");
      }
      setFieldErrors(mapped);
      if (Object.keys(mapped).length === 0) {
        setSubmitError({ kind: "error", message: t("networkDns.errors.validationFailed") });
      }
      return;
    }

    if (res.kind === "stale") {
      setSubmitError({ kind: "stale", message: t("networkDns.errors.stale") });
    } else if (res.kind === "conflict") {
      setSubmitError({ kind: "error", message: t("networkDns.errors.conflict") });
    } else {
      setSubmitError({ kind: "error", message: t("networkDns.errors.saveFailed") });
    }
  };

  const handleReload = async () => {
    const callSession = sessionRef.current;
    setReloading(true);
    try {
      await onReload();
      if (sessionRef.current === callSession) onOpenChange(false);
    } finally {
      if (sessionRef.current === callSession) setReloading(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t(
        isEdit
          ? "networkDns.upstreamModal.editTitle"
          : "networkDns.upstreamModal.createTitle",
      )}
      description={t(
        isEdit
          ? "networkDns.upstreamModal.editDesc"
          : "networkDns.upstreamModal.createDesc",
      )}
      closeLabel={t("networkDns.upstreamModal.close")}
      footer={
        <>
          <Button
            type="button"
            variant="secondary" className="mr-auto"
            size="sm"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t("forms.cancel")}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            size="sm"
            data-action="submit-dns-upstream"
            disabled={saving}
          >
            {t(
              saving
                ? "networkDns.upstreamModal.saving"
                : isEdit
                  ? "networkDns.upstreamModal.save"
                  : "networkDns.upstreamModal.create",
            )}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        {submitError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
            <span>{submitError.message}</span>
            {submitError.kind === "stale" ? (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={reloading}
                onClick={() => void handleReload()}
              >
                <RefreshCw className="size-3" strokeWidth={1.8} aria-hidden="true" />
                <span>{t("networkDns.errors.reload")}</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
          <FormField htmlFor={`${formId}-remark`} label={t("networkDns.upstreamModal.remark")}>
            <Input
              id={`${formId}-remark`}
              type="text"
              disabled={saving}
              value={draft.remark}
              onChange={(event) => setDraft((prev) => ({ ...prev, remark: event.target.value }))}
              placeholder={t("networkDns.upstreamModal.remarkPlaceholder")}
            />
          </FormField>

          <div className="grid min-w-0 gap-1.5">
            <span className="flex items-center gap-1 text-[13px] font-medium text-ink">
              <span>{t("networkDns.upstreamModal.mode")}</span>
              <GuideHoverCard
                topic="dnsUpstreams"
                facts={[
                  { label: t("networkDns.upstreamModal.mode"), value: modeOptions.find((o) => o.value === draft.modeKind)?.label ?? draft.modeKind },
                  { label: t("networkDns.upstreamModal.port"), value: draft.port.trim() || String(defaultPort) },
                ]}
                triggerSlot="field-hint"
              />
            </span>
            <SegmentedControl
              variant="field"
              options={modeOptions}
              value={draft.modeKind}
              onChange={(next) => {
                setDraft((prev) => ({
                  ...prev,
                  modeKind: next,
                  port: prev.port.trim() === String(defaultPortForUpstreamMode(prev.modeKind))
                    ? String(defaultPortForUpstreamMode(next))
                    : prev.port,
                }));
                setFieldErrors((prev) => ({
                  ...prev,
                  domain: undefined,
                  http_endpoint: undefined,
                }));
              }}
              ariaLabel={t("networkDns.upstreamModal.mode")}
              disabled={saving}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-[minmax(0,1fr)_9.5rem]">
          <FormField
            htmlFor={`${formId}-ips`}
            label={t("networkDns.upstreamModal.ips")}
            error={fieldErrors.ips}
          >
            <Input
              id={`${formId}-ips`}
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.ips)}
              aria-describedby={fieldErrors.ips ? `${formId}-ips-error` : undefined}
              value={draft.ipsText}
              onChange={(event) => setDraft((prev) => ({ ...prev, ipsText: event.target.value }))}
              placeholder={t("networkDns.upstreamModal.ipsPlaceholder")}
            />
          </FormField>

          <FormField
            htmlFor={`${formId}-port`}
            label={t("networkDns.upstreamModal.port")}
            error={fieldErrors.port}
          >
            <Input
              id={`${formId}-port`}
              type="number"
              min={1}
              max={65535}
              step={1}
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.port)}
              aria-describedby={fieldErrors.port ? `${formId}-port-error` : undefined}
              value={draft.port}
              onChange={(event) => setDraft((prev) => ({ ...prev, port: event.target.value }))}
              placeholder={t("networkDns.upstreamModal.portPlaceholder", { port: defaultPort })}
            />
          </FormField>
        </div>

        {needsDomain ? (
          <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
            <FormField
              htmlFor={`${formId}-domain`}
              label={t("networkDns.upstreamModal.domain")}
              error={fieldErrors.domain}
            >
              <Input
                id={`${formId}-domain`}
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.domain)}
                aria-describedby={fieldErrors.domain ? `${formId}-domain-error` : undefined}
                value={draft.domain}
                onChange={(event) => setDraft((prev) => ({ ...prev, domain: event.target.value }))}
                placeholder={t("networkDns.upstreamModal.domainPlaceholder")}
              />
            </FormField>

            {draft.modeKind === "https" ? (
              <FormField
                htmlFor={`${formId}-endpoint`}
                label={t("networkDns.upstreamModal.httpEndpoint")}
                error={fieldErrors.http_endpoint}
              >
                <Input
                  id={`${formId}-endpoint`}
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.http_endpoint)}
                  aria-describedby={
                    fieldErrors.http_endpoint ? `${formId}-endpoint-error` : undefined
                  }
                  value={draft.httpEndpoint}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, httpEndpoint: event.target.value }))
                  }
                  placeholder={t("networkDns.upstreamModal.httpEndpointPlaceholder")}
                />
              </FormField>
            ) : null}
          </div>
        ) : null}

        {/* Optional bind_config & IP validation */}
        <div className="space-y-3 border-t border-hairline pt-3">
          <p className="text-xs font-medium text-ink">
            {t("networkDns.upstreamModal.advancedTitle")}
          </p>
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
            <FormField
              htmlFor={`${formId}-bind4`}
              label={t("networkDns.upstreamModal.bindAddr4")}
              error={fieldErrors.bind_addr4}
            >
              <Input
                id={`${formId}-bind4`}
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.bind_addr4)}
                aria-describedby={fieldErrors.bind_addr4 ? `${formId}-bind4-error` : undefined}
                value={draft.bindAddr4}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, bindAddr4: event.target.value }))
                }
                placeholder={t("networkDns.upstreamModal.bindAddr4Placeholder")}
              />
            </FormField>

            <FormField
              htmlFor={`${formId}-bind6`}
              label={t("networkDns.upstreamModal.bindAddr6")}
              error={fieldErrors.bind_addr6}
            >
              <Input
                id={`${formId}-bind6`}
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.bind_addr6)}
                aria-describedby={fieldErrors.bind_addr6 ? `${formId}-bind6-error` : undefined}
                value={draft.bindAddr6}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, bindAddr6: event.target.value }))
                }
                placeholder={t("networkDns.upstreamModal.bindAddr6Placeholder")}
              />
            </FormField>
          </div>

          <SwitchRow
            label={t("networkDns.upstreamModal.ipValidation")}
            disabled={saving}
            checked={draft.enableIpValidation}
            onChange={(enableIpValidation) => setDraft((prev) => ({ ...prev, enableIpValidation }))}
          />
        </div>
      </form>
    </ModalDialog>
  );
}
