import { useCallback, useEffect, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { fetchNativeNetwork, saveNativeNetwork } from "@/lib/api/containers";
import type { NativeNetworkSpec } from "./containers-workbench-model";
import { formatContainerApiError } from "./useContainersWorkbench";

interface NativeNetworkDraft {
  name: string;
  bridgeName: string;
  gateway: string;
  prefix: string;
  enable: boolean;
  remark: string;
}

function emptyNetworkDraft(): NativeNetworkDraft {
  return {
    name: "",
    bridgeName: "br-ld",
    gateway: "",
    prefix: "24",
    enable: true,
    remark: "",
  };
}

function draftFromNetwork(spec: NativeNetworkSpec): NativeNetworkDraft {
  return {
    name: spec.name,
    bridgeName: spec.bridge_name,
    gateway: spec.gateway,
    prefix: String(spec.prefix),
    enable: spec.enable ?? true,
    remark: spec.remark ?? "",
  };
}

interface NativeNetworkModalProps {
  open: boolean;
  networkId: string | null;
  onOpenChange: (open: boolean) => void;
}

export function NativeNetworkModal({
  open,
  networkId,
  onOpenChange,
}: NativeNetworkModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();

  const [original, setOriginal] = useState<NativeNetworkSpec | null>(null);
  const [draft, setDraft] = useState<NativeNetworkDraft>(emptyNetworkDraft);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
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
        const net = await fetchNativeNetwork(id, signal);
        if (signal?.aborted) return;
        setOriginal(net);
        setDraft(draftFromNetwork(net));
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
    if (!networkId) {
      setOriginal(null);
      setDraft(emptyNetworkDraft());
      setLoading(false);
      setLoadError(null);
      setStaleConflict(false);
      setFieldErrors({});
      setFormError(null);
      return;
    }
    const controller = new AbortController();
    void loadExisting(networkId, controller.signal);
    return () => controller.abort();
  }, [open, networkId, loadExisting]);

  function patchDraft<K extends keyof NativeNetworkDraft>(
    key: K,
    value: NativeNetworkDraft[K],
  ) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function mapIssues(issues: readonly string[]): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const issue of issues) {
      if (issue === "name") errors.name = t("containers.assets.networks.modal.validation.name");
      else if (issue === "bridge_name") {
        errors.bridge_name = t("containers.assets.networks.modal.validation.bridgeName");
      } else if (issue === "gateway") {
        errors.gateway = t("containers.assets.networks.modal.validation.gateway");
      } else if (issue === "prefix") {
        errors.prefix = t("containers.assets.networks.modal.validation.prefix");
      } else {
        errors._form = t("containers.assets.networks.modal.validation.generic");
      }
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loading || (networkId && !original)) return;

    setFieldErrors({});
    setFormError(null);
    setStaleConflict(false);

    const parsedPrefix = Number(draft.prefix.trim());
    const payload: NativeNetworkSpec = {
      name: draft.name.trim(),
      bridge_name: draft.bridgeName.trim(),
      gateway: draft.gateway.trim(),
      prefix: Number.isInteger(parsedPrefix) ? parsedPrefix : -1,
      enable: draft.enable,
      remark: draft.remark.trim(),
    };

    setSaving(true);
    const result = original
      ? await saveNativeNetwork(original, payload)
      : await saveNativeNetwork(null, payload);
    setSaving(false);

    if (result.kind === "success") {
      notify(
        t(original ? "containers.toast.networkUpdated" : "containers.toast.networkCreated", {
          name: payload.name,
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
      const mapped = mapIssues(issues);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        if (mapped._form) setFormError(mapped._form);
      } else {
        setFormError(formatContainerApiError(t, result.error));
      }
      return;
    }

    if (result.kind === "stale") {
      setStaleConflict(true);
      setFormError(t("containers.assets.networks.modal.staleNotice"));
      return;
    }

    setFormError(formatContainerApiError(t, result.error));
  }

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t(
        networkId
          ? "containers.assets.networks.modal.editTitle"
          : "containers.assets.networks.modal.createTitle",
      )}
      description={t("containers.assets.networks.modal.description")}
      closeLabel={t("containers.assets.networks.modal.close")}
      footer={
        <>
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
            form="native-network-form"
            variant="primary"
            size="sm"
            data-action="save-native-network"
            disabled={saving || loading || Boolean(loadError) || staleConflict}
          >
            {saving
              ? t("containers.assets.networks.modal.saving")
              : t(
                  networkId
                    ? "containers.assets.networks.modal.save"
                    : "containers.assets.networks.modal.create",
                )}
          </Button>
        </>
      }
    >
      {loading ? (
        <p className="py-10 text-center text-xs text-muted">
          {t("containers.assets.networks.modal.loading")}
        </p>
      ) : loadError ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <FormError>{loadError}</FormError>
          {networkId ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void loadExisting(networkId)}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>{t("common.retry")}</span>
            </Button>
          ) : null}
        </div>
      ) : (
        <form id="native-network-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {staleConflict && networkId ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warn/30 bg-warn-soft/50 px-3 py-2 text-xs text-ink">
              <span>{t("containers.assets.networks.modal.staleNotice")}</span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => void loadExisting(networkId)}
              >
                <RefreshCw className="size-3" aria-hidden="true" />
                <span>{t("containers.assets.networks.modal.reloadLatest")}</span>
              </Button>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              htmlFor="native-net-name"
              label={t("containers.assets.networks.modal.name")}
              error={fieldErrors.name}
            >
              <Input
                id="native-net-name"
                aria-invalid={fieldErrors.name ? "true" : undefined}
                aria-describedby={fieldErrors.name ? "native-net-name-error" : undefined}
                value={draft.name}
                placeholder={t("containers.assets.networks.modal.namePlaceholder")}
                onChange={(e) => patchDraft("name", e.currentTarget.value)}
              />
            </FormField>

            <FormField
              htmlFor="native-net-bridge"
              label={t("containers.assets.networks.modal.bridgeName")}
              error={fieldErrors.bridge_name}
            >
              <Input
                id="native-net-bridge"
                aria-invalid={fieldErrors.bridge_name ? "true" : undefined}
                aria-describedby={fieldErrors.bridge_name ? "native-net-bridge-error" : undefined}
                value={draft.bridgeName}
                placeholder={t("containers.assets.networks.modal.bridgeNamePlaceholder")}
                onChange={(e) => patchDraft("bridgeName", e.currentTarget.value)}
              />
              <span className="text-[0.6875rem] text-hint">
                {t("containers.assets.networks.modal.bridgeNameHint")}
              </span>
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              htmlFor="native-net-gateway"
              label={t("containers.assets.networks.modal.gateway")}
              error={fieldErrors.gateway}
            >
              <Input
                id="native-net-gateway"
                aria-invalid={fieldErrors.gateway ? "true" : undefined}
                aria-describedby={fieldErrors.gateway ? "native-net-gateway-error" : undefined}
                value={draft.gateway}
                placeholder={t("containers.assets.networks.modal.gatewayPlaceholder")}
                onChange={(e) => patchDraft("gateway", e.currentTarget.value)}
              />
            </FormField>

            <FormField
              htmlFor="native-net-prefix"
              label={t("containers.assets.networks.modal.prefix")}
              error={fieldErrors.prefix}
            >
              <Input
                id="native-net-prefix"
                type="number"
                min={1}
                max={32}
                aria-invalid={fieldErrors.prefix ? "true" : undefined}
                aria-describedby={fieldErrors.prefix ? "native-net-prefix-error" : undefined}
                value={draft.prefix}
                placeholder={t("containers.assets.networks.modal.prefixPlaceholder")}
                onChange={(e) => patchDraft("prefix", e.currentTarget.value)}
              />
            </FormField>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-control border border-hairline bg-surface-subtle/35 px-3 py-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={draft.enable}
              onChange={(e) => patchDraft("enable", e.currentTarget.checked)}
              className="size-3.5 accent-accent"
            />
            <span>{t("containers.assets.networks.modal.enable")}</span>
          </label>

          <FormField
            htmlFor="native-net-remark"
            label={t("containers.assets.networks.modal.remark")}
          >
            <Input
              id="native-net-remark"
              value={draft.remark}
              placeholder={t("containers.assets.networks.modal.remarkPlaceholder")}
              onChange={(e) => patchDraft("remark", e.currentTarget.value)}
            />
          </FormField>

          {formError && !staleConflict ? <FormError>{formError}</FormError> : null}
        </form>
      )}
    </ModalDialog>
  );
}
