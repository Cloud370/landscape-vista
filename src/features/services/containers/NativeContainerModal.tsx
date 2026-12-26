import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { SwitchRow } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { fetchNativeContainer, saveNativeContainer } from "@/lib/api/containers";
import { cn } from "@/lib/utils";
import {
  formatNativeArgv,
  formatNativeEnvLines,
  parseNativeArgv,
  parseNativeEnvLines,
  type NativeContainerSpec,
  type NativeNetworkItem,
} from "./containers-workbench-model";
import { formatContainerApiError } from "./useContainersWorkbench";

type NetworkMode = "none" | "veth" | "bridge";
type RestartMode = "no" | "always" | "on_failure";

interface NativeContainerDraft {
  name: string;
  image: string;
  enable: boolean;
  networkMode: NetworkMode;
  networkId: string;
  ipv4: string;
  hostIpv4: string;
  mac: string;
  entrypointText: string;
  argsText: string;
  restart: RestartMode;
  envText: string;
  remark: string;
  noNewPrivileges: boolean;
  readonlyRootfs: boolean;
  runAsRoot: boolean;
}

function emptyDraft(): NativeContainerDraft {
  return {
    name: "",
    image: "",
    enable: true,
    networkMode: "none",
    networkId: "",
    ipv4: "",
    hostIpv4: "",
    mac: "",
    entrypointText: "",
    argsText: "",
    restart: "on_failure",
    envText: "",
    remark: "",
    noNewPrivileges: true,
    readonlyRootfs: false,
    runAsRoot: false,
  };
}

function draftFromSpec(spec: NativeContainerSpec): NativeContainerDraft {
  const mode: NetworkMode =
    spec.network_mode === "bridge" || spec.network_mode === "veth" ? spec.network_mode : "none";
  const restart: RestartMode =
    spec.config.restart === "always" || spec.config.restart === "no"
      ? spec.config.restart
      : "on_failure";
  return {
    name: spec.config.name,
    image: spec.config.image,
    enable: spec.enable ?? true,
    networkMode: mode,
    networkId: spec.network_id ?? "",
    ipv4: spec.ipv4 ?? "",
    hostIpv4: spec.host_ipv4 ?? "",
    mac: spec.mac ?? "",
    entrypointText: formatNativeArgv(spec.config.entrypoint),
    argsText: formatNativeArgv(spec.config.args),
    restart,
    envText: formatNativeEnvLines(spec.config.env),
    remark: spec.remark ?? "",
    noNewPrivileges: spec.config.security?.no_new_privileges ?? true,
    readonlyRootfs: spec.config.security?.readonly_rootfs ?? false,
    runAsRoot: spec.config.security?.run_as_root ?? false,
  };
}

interface NativeContainerModalProps {
  open: boolean;
  containerId: string | null;
  networks: readonly NativeNetworkItem[];
  onOpenChange: (open: boolean) => void;
}

export function NativeContainerModal({
  open,
  containerId,
  networks,
  onOpenChange,
}: NativeContainerModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();

  const [original, setOriginal] = useState<NativeContainerSpec | null>(null);
  const [draft, setDraft] = useState<NativeContainerDraft>(emptyDraft);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [staleConflict, setStaleConflict] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const loadExisting = useCallback(
    async (id: string, signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      setStaleConflict(false);
      setFieldErrors({});
      setFormError(null);
      try {
        const detail = await fetchNativeContainer(id, signal);
        if (signal?.aborted) return;
        setOriginal(detail.container);
        setDraft(draftFromSpec(detail.container));
      } catch (cause) {
        if (signal?.aborted) return;
        setLoadError(formatContainerApiError(t, cause));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (!open) return;
    if (!containerId) {
      setOriginal(null);
      setDraft(emptyDraft());
      setLoading(false);
      setLoadError(null);
      setStaleConflict(false);
      setFieldErrors({});
      setFormError(null);
      setAdvancedOpen(false);
      return;
    }
    const controller = new AbortController();
    void loadExisting(containerId, controller.signal);
    return () => controller.abort();
  }, [open, containerId, loadExisting]);

  const networkModeOptions = useMemo<SegmentedOption<NetworkMode>[]>(
    () => [
      { value: "none", label: t("containers.native.networkModes.none") },
      { value: "veth", label: t("containers.native.networkModes.veth") },
      { value: "bridge", label: t("containers.native.networkModes.bridge") },
    ],
    [t],
  );

  const restartOptions = useMemo(
    () => [
      { value: "no" as const, label: t("containers.native.editor.restartOptions.no") },
      { value: "always" as const, label: t("containers.native.editor.restartOptions.always") },
      { value: "on_failure" as const, label: t("containers.native.editor.restartOptions.on_failure") },
    ],
    [t],
  );

  const bridgeOptions = useMemo(
    () =>
      networks
        .filter((net): net is NativeNetworkItem & { id: string } => Boolean(net.id))
        .map((net) => ({
          value: net.id,
          label: net.name,
          meta: net.bridge,
          description: `${net.gateway}/${net.prefix}`,
        })),
    [networks],
  );
  const unavailableBridge = draft.networkId && !bridgeOptions.some(({ value }) => value === draft.networkId);

  function patchDraft<K extends keyof NativeContainerDraft>(
    key: K,
    value: NativeContainerDraft[K],
  ) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function handleNetworkModeChange(nextMode: NetworkMode) {
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.network_mode;
      delete next.network_id;
      delete next.ipv4;
      delete next.host_ipv4;
      return next;
    });
    setDraft((prev) => {
      if (nextMode === "none") {
        return { ...prev, networkMode: "none", networkId: "", ipv4: "", hostIpv4: "", mac: "" };
      }
      if (nextMode === "bridge") {
        return {
          ...prev,
          networkMode: "bridge",
          networkId: prev.networkId || bridgeOptions[0]?.value || "",
          hostIpv4: "",
        };
      }
      return { ...prev, networkMode: "veth", networkId: "" };
    });
  }

  function mapValidationIssues(issues: readonly string[]): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const issue of issues) {
      if (issue === "config.name") {
        errors.name = t("containers.native.editor.validation.name");
      } else if (issue === "config.image") {
        errors.image = t("containers.native.editor.validation.image");
      } else if (issue === "network_id") {
        errors.network_id = t("containers.native.editor.validation.networkId");
      } else if (issue === "host_ipv4") {
        errors.host_ipv4 =
          draft.networkMode === "bridge"
            ? t("containers.native.editor.validation.hostIpv4Forbidden")
            : t(draft.hostIpv4.trim() === draft.ipv4.trim() ? "containers.native.editor.validation.hostIpv4Same" : "containers.native.editor.validation.ipv4");
      } else if (issue.startsWith("config.entrypoint")) {
        errors.entrypoint = t("containers.native.editor.validation.entrypoint");
      } else if (issue === "network_mode") {
        errors.network_mode = t("containers.native.editor.validation.networkNone");
      } else if (issue === "ipv4") {
        errors.ipv4 = t("containers.native.editor.validation.ipv4");
      } else {
        errors._form = t("containers.native.editor.validation.generic");
      }
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loading || staleConflict || (containerId && !original)) return;

    setFieldErrors({});
    setFormError(null);
    setStaleConflict(false);

    const parsedEnv = !original || draft.envText !== formatNativeEnvLines(original.config.env)
      ? parseNativeEnvLines(draft.envText)
      : null;
    const entrypoint = parseNativeArgv(draft.entrypointText);
    const args = parseNativeArgv(draft.argsText);
    const advancedErrors: Record<string, string> = {};
    if (parsedEnv?.invalidLines.length) advancedErrors.env = t("containers.native.editor.validation.env");
    if (!entrypoint || entrypoint.includes("")) advancedErrors.entrypoint = t("containers.native.editor.validation.entrypoint");
    if (!args) advancedErrors.args = t("containers.native.editor.validation.args");
    if (!entrypoint || !args || Object.keys(advancedErrors).length) {
      setAdvancedOpen(true);
      setFieldErrors(advancedErrors);
      return;
    }

    const trimmedIpv4 = draft.ipv4.trim();
    const trimmedHostIpv4 = draft.hostIpv4.trim();
    const trimmedMac = draft.mac.trim();

    const payload: NativeContainerSpec = {
      enable: draft.enable,
      network_mode: draft.networkMode,
      network_id: draft.networkMode === "bridge" ? draft.networkId || null : null,
      ipv4: draft.networkMode === "none" ? null : trimmedIpv4 || null,
      host_ipv4: draft.networkMode === "veth" ? trimmedHostIpv4 || null : null,
      mac: draft.networkMode === "none" ? null : trimmedMac || null,
      remark: draft.remark.trim(),
      config: {
        name: draft.name.trim(),
        image: draft.image.trim(),
        ...(original && draft.entrypointText === formatNativeArgv(original.config.entrypoint)
          ? {} : { entrypoint: entrypoint.length ? entrypoint : null }),
        ...(original && draft.argsText === formatNativeArgv(original.config.args) ? {} : { args }),
        ...(parsedEnv ? { env: parsedEnv.env } : {}),
        restart: draft.restart,
        security: {
          ...(original?.config.security ?? {}),
          no_new_privileges: draft.noNewPrivileges,
          readonly_rootfs: draft.readonlyRootfs,
          run_as_root: draft.runAsRoot,
        },
      },
    };

    setSaving(true);
    const result = original
      ? await saveNativeContainer(original, payload)
      : await saveNativeContainer(null, payload);
    setSaving(false);

    if (result.kind === "success") {
      notify(
        t(original ? "containers.toast.nativeUpdated" : "containers.toast.nativeCreated", {
          name: payload.config.name,
        }),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (result.kind === "validation") {
      const issues =
        result.error && typeof result.error === "object" && "issues" in result.error
          ? (result.error.issues as string[])
          : [];
      const mapped = mapValidationIssues(issues);
      if (Object.keys(mapped).length > 0) {
        if (mapped.entrypoint) setAdvancedOpen(true);
        setFieldErrors(mapped);
        if (mapped._form) setFormError(mapped._form);
      } else {
        setFormError(formatContainerApiError(t, result.error));
      }
      return;
    }

    if (result.kind === "stale") {
      setStaleConflict(true);
      setFormError(t("containers.native.editor.staleNotice"));
      return;
    }

    setFormError(formatContainerApiError(t, result.error));
  }

  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => { if (!saving) onOpenChange(next); }}
      size="wide"
      title={t(
        containerId
          ? "containers.native.editor.editTitle"
          : "containers.native.editor.createTitle",
      )}
      description={t("containers.native.editor.description")}
      closeLabel={t("containers.native.editor.close")}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t("forms.cancel")}
          </Button>
          <Button
            type="submit"
            form="native-container-form"
            variant="primary"
            size="sm"
            data-action="save-native-container"
            disabled={saving || loading || Boolean(loadError) || staleConflict}
          >
            {saving
              ? t("containers.native.editor.saving")
              : t(
                  containerId
                    ? "containers.native.editor.save"
                    : "containers.native.editor.create",
                )}
          </Button>
        </div>
      }
    >
      {loading ? (
        <p className="py-10 text-center text-xs text-muted">
          {t("containers.native.editor.loading")}
        </p>
      ) : loadError ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <FormError>{loadError}</FormError>
          {containerId ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void loadExisting(containerId)}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>{t("common.retry")}</span>
            </Button>
          ) : null}
        </div>
      ) : (
        <form id="native-container-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {staleConflict && containerId ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warn/30 bg-warn-soft/50 px-3 py-2 text-xs text-ink">
              <span>{t("containers.native.editor.staleNotice")}</span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => void loadExisting(containerId)}
              >
                <RefreshCw className="size-3" aria-hidden="true" />
                <span>{t("containers.native.editor.reloadLatest")}</span>
              </Button>
            </div>
          ) : null}

          <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
            <FormField
              htmlFor="native-name"
              label={t("containers.native.editor.name")}
              error={fieldErrors.name}
            >
              <Input
                id="native-name"
                aria-invalid={fieldErrors.name ? "true" : undefined}
                aria-describedby={fieldErrors.name ? "native-name-error" : undefined}
                value={draft.name}
                placeholder={t("containers.native.editor.namePlaceholder")}
                onChange={(event) => patchDraft("name", event.currentTarget.value)}
              />
              <span className="text-[0.6875rem] text-hint">
                {t("containers.native.editor.nameHint")}
              </span>
            </FormField>

            <FormField
              htmlFor="native-image"
              label={t("containers.native.editor.image")}
              guideTopic="dockerRegistryPorts"
              error={fieldErrors.image}
            >
              <Input
                id="native-image"
                aria-invalid={fieldErrors.image ? "true" : undefined}
                aria-describedby={fieldErrors.image ? "native-image-error" : undefined}
                value={draft.image}
                placeholder={t("containers.native.editor.imagePlaceholder")}
                onChange={(event) => patchDraft("image", event.currentTarget.value)}
              />
            </FormField>
          </div>

          <SwitchRow
            label={t("containers.native.editor.enable")}
            info={t("containers.native.editor.enableHint")}
            checked={draft.enable}
            onChange={(checked) => patchDraft("enable", checked)}
          />

          <div className="space-y-3 border-t border-hairline pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px] font-medium text-ink">
                <GuideHoverCard topic="containerRuntimes" facts={[]} triggerSlot="field-hint">
                  {t("containers.native.editor.networkMode")}
                </GuideHoverCard>
              </div>
              <SegmentedControl
                options={networkModeOptions}
                value={draft.networkMode}
                onChange={handleNetworkModeChange}
                ariaLabel={t("containers.native.editor.networkMode")}
                variant="field"
              />
            </div>

            <p className="text-xs text-muted">
              {t(`containers.native.editor.networkModeHint.${draft.networkMode}`)}
            </p>
            {fieldErrors.network_mode ? <FormError>{fieldErrors.network_mode}</FormError> : null}

            {draft.networkMode === "bridge" ? (
              <FormField htmlFor="native-bridge" label={t("containers.native.editor.bridgeNetwork")} error={fieldErrors.network_id}>
                <SelectMenu id="native-bridge" variant="field" label={t("containers.native.editor.bridgeNetwork")}
                  value={draft.networkId} searchable
                  options={unavailableBridge ? [...bridgeOptions, {
                    value: draft.networkId, label: t("containers.native.editor.unavailableBridge"), meta: draft.networkId, description: "",
                  }] : bridgeOptions}
                  disabled={!bridgeOptions.length} aria-invalid={Boolean(fieldErrors.network_id)}
                  aria-describedby={fieldErrors.network_id ? "native-bridge-error" : undefined}
                  triggerLabel={draft.networkId ? undefined : t("containers.native.editor.selectBridge")}
                  onChange={(networkId) => patchDraft("networkId", networkId)} />
                {!bridgeOptions.length && <p className="text-xs text-warn">{t("containers.native.editor.noBridgeHint")}</p>}
              </FormField>
            ) : null}

            {draft.networkMode !== "none" ? (
              <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
                <FormField
                  htmlFor="native-ipv4"
                  label={t("containers.native.editor.ipv4")}
                  error={fieldErrors.ipv4}
                >
                  <Input
                    id="native-ipv4"
                    aria-invalid={fieldErrors.ipv4 ? "true" : undefined}
                    aria-describedby={fieldErrors.ipv4 ? "native-ipv4-error" : undefined}
                    value={draft.ipv4}
                    placeholder={t("containers.native.editor.ipv4Placeholder")}
                    onChange={(event) => patchDraft("ipv4", event.currentTarget.value)}
                  />
                </FormField>

                {draft.networkMode === "veth" ? (
                  <FormField
                    htmlFor="native-host-ipv4"
                    label={t("containers.native.editor.hostIpv4")}
                    error={fieldErrors.host_ipv4}
                  >
                    <Input
                      id="native-host-ipv4"
                      aria-invalid={fieldErrors.host_ipv4 ? "true" : undefined}
                      aria-describedby={fieldErrors.host_ipv4 ? "native-host-ipv4-error" : undefined}
                      value={draft.hostIpv4}
                      placeholder={t("containers.native.editor.hostIpv4Placeholder")}
                      onChange={(event) => patchDraft("hostIpv4", event.currentTarget.value)}
                    />
                  </FormField>
                ) : null}

                <FormField htmlFor="native-mac" label={t("containers.native.editor.mac")}>
                  <Input
                    id="native-mac"
                    value={draft.mac}
                    placeholder={t("containers.native.editor.macPlaceholder")}
                    onChange={(event) => patchDraft("mac", event.currentTarget.value)}
                  />
                </FormField>
              </div>
            ) : null}
          </div>

          <div className="border-t border-hairline">
            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 py-2.5 text-left text-xs font-medium text-ink hover:bg-surface-subtle/40"
            >
              <span>{t("containers.native.editor.advancedToggle")}</span>
              <ChevronDown
                className={cn(
                  "size-3.5 text-muted transition-transform",
                  advancedOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>

            {advancedOpen ? (
              <div className="space-y-3 pb-2">
                <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
                  <FormField
                    htmlFor="native-entrypoint"
                    label={t("containers.native.editor.entrypoint")}
                    error={fieldErrors.entrypoint}
                  >
                    <Input
                      id="native-entrypoint"
                      aria-invalid={Boolean(fieldErrors.entrypoint)}
                      aria-describedby={fieldErrors.entrypoint ? "native-entrypoint-error" : undefined}
                      spellCheck={false}
                      value={draft.entrypointText}
                      placeholder={t("containers.native.editor.entrypointPlaceholder")}
                      onChange={(event) => patchDraft("entrypointText", event.currentTarget.value)}
                    />
                  </FormField>

                  <FormField htmlFor="native-args" label={t("containers.native.editor.args")} error={fieldErrors.args}>
                    <Input
                      id="native-args"
                      aria-invalid={Boolean(fieldErrors.args)}
                      aria-describedby={fieldErrors.args ? "native-args-error" : undefined}
                      spellCheck={false}
                      value={draft.argsText}
                      placeholder={t("containers.native.editor.argsPlaceholder")}
                      onChange={(event) => patchDraft("argsText", event.currentTarget.value)}
                    />
                  </FormField>
                </div>

                <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
                  <FormField htmlFor="native-restart" label={t("containers.native.editor.restart")}>
                    <SelectMenu id="native-restart" variant="field" label={t("containers.native.editor.restart")}
                      value={draft.restart} options={restartOptions} onChange={(next) => patchDraft("restart", next)} />
                  </FormField>
                  <FormField htmlFor="native-remark" label={t("containers.native.editor.remark")}>
                    <Input
                      id="native-remark"
                      value={draft.remark}
                      placeholder={t("containers.native.editor.remarkPlaceholder")}
                      onChange={(event) => patchDraft("remark", event.currentTarget.value)}
                    />
                  </FormField>
                </div>

                <FormField htmlFor="native-env" label={t("containers.native.editor.env")} error={fieldErrors.env}>
                  <textarea
                    id="native-env"
                    aria-invalid={Boolean(fieldErrors.env)}
                    aria-describedby={fieldErrors.env ? "native-env-error" : undefined}
                    spellCheck={false}
                    rows={3}
                    value={draft.envText}
                    placeholder={t("containers.native.editor.envPlaceholder")}
                    onChange={(event) => patchDraft("envText", event.currentTarget.value)}
                    className="w-full rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-xs text-ink outline-none placeholder:text-hint aria-invalid:border-danger focus:border-accent focus:ring-3 focus:ring-accent/10"
                  />
                </FormField>

                <div className="space-y-1 border-t border-hairline pt-2">
                  <span className="block text-xs font-medium text-ink">
                    {t("containers.native.editor.security")}
                  </span>
                  <SwitchRow
                    label={t("containers.native.editor.noNewPrivileges")}
                    checked={draft.noNewPrivileges}
                    onChange={(checked) => patchDraft("noNewPrivileges", checked)}
                  />
                  <SwitchRow
                    label={t("containers.native.editor.readonlyRootfs")}
                    checked={draft.readonlyRootfs}
                    onChange={(checked) => patchDraft("readonlyRootfs", checked)}
                  />
                  <SwitchRow
                    label={t("containers.native.editor.runAsRoot")}
                    checked={draft.runAsRoot}
                    onChange={(checked) => patchDraft("runAsRoot", checked)}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {formError && !staleConflict ? <FormError>{formError}</FormError> : null}
        </form>
      )}
    </ModalDialog>
  );
}
