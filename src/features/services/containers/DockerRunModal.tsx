import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { useToast } from "@/components/ui/toast";
import { runDockerCommand, runDockerContainer } from "@/lib/api/containers";
import {
  buildDockerRawSpec,
  buildDockerRestartSpec,
  parseKeyValueRows,
  type DockerCmdSpec,
  type DockerStateBundle,
  type KeyValueDraftRow,
} from "./containers-workbench-model";
import { formatContainerApiError } from "./useContainersWorkbench";

type RunMode = "cmd" | "spec";
type DockerRestartValue = "none" | "always" | "unless-stopped" | "on-failure";

let kvCounter = 0;
function nextKvRow(): KeyValueDraftRow {
  kvCounter += 1;
  return { uid: `dkv-${kvCounter}`, key: "", value: "" };
}

interface DockerRunModalProps {
  open: boolean;
  initialImage: string;
  networks: NonNullable<DockerStateBundle["networks"]>;
  containers: NonNullable<DockerStateBundle["containers"]>;
  onOpenChange: (open: boolean) => void;
}

export function DockerRunModal({ open, initialImage, networks, containers, onOpenChange }: DockerRunModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();

  const [mode, setMode] = useState<RunMode>("cmd");
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  useEffect(() => {
    if (open) setImage(initialImage);
  }, [open, initialImage]);
  const [entrypoint, setEntrypoint] = useState("");
  const [params, setParams] = useState("");
  const [restart, setRestart] = useState<DockerRestartValue>("none");
  const [restartRetries, setRestartRetries] = useState("3");
  const [ports, setPorts] = useState<KeyValueDraftRow[]>([]);
  const [volumes, setVolumes] = useState<KeyValueDraftRow[]>([]);
  const [envRows, setEnvRows] = useState<KeyValueDraftRow[]>([]);
  const [labelRows, setLabelRows] = useState<KeyValueDraftRow[]>([]);
  const [networkMode, setNetworkMode] = useState("");
  const [customNetwork, setCustomNetwork] = useState(false);
  const [extraJson, setExtraJson] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"name" | "image" | "json" | "retries", string>>>({});
  const [invalidRows, setInvalidRows] = useState<ReadonlySet<string>>(() => new Set());
  const validation = (key: string) => t(`containers.docker.runModal.validation.${key}`);
  const builtinNetworks = ["bridge", "host", "none"] as const;
  const networkChoices = [
    { value: "", label: t("containers.docker.runModal.networkDefault") },
    ...builtinNetworks.map((value) => ({ value, label: t(`containers.docker.runModal.networkModes.${value}`) })),
    ...networks.flatMap(({ name }) => builtinNetworks.some((value) => value === name) ? [] : [{ value: name, label: name }]),
    ...containers.flatMap(({ name }) => name ? [{
      value: `container:${name}`, label: t("containers.docker.runModal.networkTarget", { name }),
    }] : []),
    { value: "$custom", label: t("containers.docker.runModal.networkCustom") },
  ];

  const modeOptions = useMemo<SegmentedOption<RunMode>[]>(
    () => [
      { value: "cmd", label: t("containers.docker.runModal.modes.cmd") },
      { value: "spec", label: t("containers.docker.runModal.modes.spec") },
    ],
    [t],
  );

  const restartOptions = useMemo(
    () => [
      { value: "none" as const, label: t("containers.docker.runModal.restartOptions.none") },
      { value: "always" as const, label: t("containers.docker.runModal.restartOptions.always") },
      {
        value: "unless-stopped" as const,
        label: t("containers.docker.runModal.restartOptions.unless-stopped"),
      },
      {
        value: "on-failure" as const,
        label: t("containers.docker.runModal.restartOptions.on-failure"),
      },
    ],
    [t],
  );

  function resetForm() {
    setName("");
    setImage("");
    setEntrypoint("");
    setParams("");
    setRestart("none");
    setRestartRetries("3");
    setPorts([]);
    setVolumes([]);
    setEnvRows([]);
    setLabelRows([]);
    setNetworkMode("");
    setCustomNetwork(false);
    setExtraJson("");
    setFormError(null);
    setFieldErrors({});
    setInvalidRows(new Set());
  }

  function handleOpenChange(next: boolean) {
    if (!next && submitting) return;
    if (!next) resetForm();
    onOpenChange(next);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedImage = image.trim();
    const trimmedName = name.trim();
    const errors: typeof fieldErrors = {};
    if (!trimmedImage) errors.image = validation("imageRequired");
    if (mode === "spec" && !trimmedName) errors.name = validation("nameRequired");
    const retries = restartRetries.trim();
    if (mode === "cmd" && restart === "on-failure" && retries && (!/^\d+$/.test(retries) || Number(retries) > 100)) {
      errors.retries = validation("retries");
    }
    const rows = mode === "cmd" ? [...ports, ...volumes, ...envRows, ...labelRows] : [];
    const incomplete = new Set(rows.filter(({ key, value }) => !key.trim() && value.trim()).map(({ uid }) => uid));
    setFieldErrors(errors);
    setInvalidRows(incomplete);
    if (Object.keys(errors).length || incomplete.size) return;

    if (mode === "cmd") {
      const payload: DockerCmdSpec = {
        image_name: trimmedImage,
        ...(trimmedName ? { container_name: trimmedName } : {}),
        ...(entrypoint.trim() ? { entrypoint: entrypoint.trim() } : {}),
        ...(params.trim() ? { params: params.trim() } : {}),
        ...buildDockerRestartSpec(restart, restartRetries),
        ...(parseKeyValueRows(ports).length > 0 ? { ports: parseKeyValueRows(ports) } : {}),
        ...(parseKeyValueRows(volumes).length > 0 ? { volumes: parseKeyValueRows(volumes) } : {}),
        ...(parseKeyValueRows(envRows).length > 0
          ? { environment: parseKeyValueRows(envRows) }
          : {}),
        ...(parseKeyValueRows(labelRows).length > 0 ? { labels: parseKeyValueRows(labelRows) } : {}),
      };
      setSubmitting(true);
      const result = await runDockerCommand(payload);
      setSubmitting(false);
      if (result.kind === "success") {
        notify(t("containers.toast.dockerRunCreated"), "success");
        resetForm();
        onOpenChange(false);
      } else {
        setFormError(formatContainerApiError(t, result.error));
      }
      return;
    }

    const spec = buildDockerRawSpec({ image: trimmedImage, networkMode, extraJson });
    if (!spec.ok) {
      setFieldErrors(spec.code === "image" ? { image: validation("imageRequired") } : { json: validation("invalidJson") });
      return;
    }

    setSubmitting(true);
    const result = await runDockerContainer(trimmedName, spec.body);
    setSubmitting(false);
    if (result.kind === "success") {
      notify(t("containers.toast.dockerRunCreated"), "success");
      resetForm();
      onOpenChange(false);
    } else {
      setFormError(formatContainerApiError(t, result.error));
    }
  }

  return (
    <ModalDialog
      open={open}
      onOpenChange={handleOpenChange}
      size="wide"
      title={t("containers.docker.runModal.title")}
      description={t("containers.docker.runModal.description")}
      closeLabel={t("containers.docker.runModal.close")}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={submitting}
            onClick={() => handleOpenChange(false)}
          >
            {t("forms.cancel")}
          </Button>
          <Button
            type="submit"
            form="docker-run-form"
            variant="primary"
            size="sm"
            disabled={submitting}
          >
            {submitting
              ? t("containers.docker.runModal.submitting")
              : t("containers.docker.runModal.submit")}
          </Button>
        </div>
      }
    >
      <form noValidate id="docker-run-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted">
            {t("containers.docker.runModal.modeLabel")}
          </span>
          <SegmentedControl
            options={modeOptions}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setFieldErrors({});
              setInvalidRows(new Set());
              setFormError(null);
            }}
            ariaLabel={t("containers.docker.runModal.modeLabel")}
            variant="field"
          />
        </div>

        <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
          <FormField htmlFor="docker-run-name" label={t("containers.docker.runModal.name")} error={fieldErrors.name}>
            <Input
              id="docker-run-name" aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "docker-run-name-error" : undefined}
              value={name}
              placeholder={t("containers.docker.runModal.namePlaceholder")}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </FormField>

          <FormField htmlFor="docker-run-image" label={t("containers.docker.runModal.image")} guideTopic="dockerRegistryPorts" error={fieldErrors.image}>
            <Input
              id="docker-run-image" aria-invalid={Boolean(fieldErrors.image)}
              aria-describedby={fieldErrors.image ? "docker-run-image-error" : undefined}
              value={image}
              placeholder={t("containers.docker.runModal.imagePlaceholder")}
              onChange={(event) => setImage(event.currentTarget.value)}
            />
          </FormField>
        </div>

        {mode === "cmd" ? (
          <div className="space-y-3.5">
            <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
              <FormField
                htmlFor="docker-run-entrypoint"
                label={t("containers.docker.runModal.entrypoint")}
              >
                <Input
                  id="docker-run-entrypoint"
                  value={entrypoint}
                  placeholder={t("containers.docker.runModal.entrypointPlaceholder")}
                  onChange={(event) => setEntrypoint(event.currentTarget.value)}
                />
              </FormField>

              <FormField htmlFor="docker-run-params" label={t("containers.docker.runModal.params")}>
                <Input
                  id="docker-run-params"
                  aria-describedby="docker-run-params-hint"
                  value={params}
                  placeholder={t("containers.docker.runModal.paramsPlaceholder")}
                  onChange={(event) => setParams(event.currentTarget.value)}
                />
                <p id="docker-run-params-hint" className="text-[0.6875rem] leading-relaxed text-hint">
                  {t("containers.docker.runModal.paramsHint")}
                </p>
              </FormField>
            </div>

            <div className="grid items-start gap-3 sm:grid-cols-2">
              <FormField htmlFor="docker-run-restart" label={t("containers.docker.runModal.restart")}>
                <SelectMenu id="docker-run-restart" variant="field"
                  label={t("containers.docker.runModal.restart")} value={restart}
                  options={restartOptions} onChange={setRestart} />
              </FormField>

              {restart === "on-failure" ? (
                <FormField
                  htmlFor="docker-run-retries"
                  label={t("containers.docker.runModal.restartMaxRetries")} error={fieldErrors.retries}
                >
                  <Input
                    id="docker-run-retries"
                    inputMode="numeric" aria-invalid={Boolean(fieldErrors.retries)}
                    aria-describedby={fieldErrors.retries ? "docker-run-retries-error" : undefined}
                    value={restartRetries}
                    onChange={(event) => setRestartRetries(event.currentTarget.value)}
                  />
                </FormField>
              ) : null}
            </div>

            <KeyValueEditorSection
              title={t("containers.docker.runModal.ports")}
              rows={ports} invalidRows={invalidRows}
              keyPlaceholder={t("containers.docker.runModal.portsKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.portsValuePlaceholder")}
              onChange={setPorts}
            />

            <KeyValueEditorSection
              title={t("containers.docker.runModal.volumes")}
              rows={volumes} invalidRows={invalidRows}
              keyPlaceholder={t("containers.docker.runModal.volumesKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.volumesValuePlaceholder")}
              onChange={setVolumes}
            />

            <KeyValueEditorSection
              title={t("containers.docker.runModal.env")}
              rows={envRows} invalidRows={invalidRows}
              keyPlaceholder={t("containers.docker.runModal.envKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.envValuePlaceholder")}
              onChange={setEnvRows}
            />

            <KeyValueEditorSection
              title={t("containers.docker.runModal.labels")}
              rows={labelRows} invalidRows={invalidRows}
              keyPlaceholder={t("containers.docker.runModal.labelsKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.labelsValuePlaceholder")}
              onChange={setLabelRows}
            />
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
              <FormField htmlFor="docker-run-netmode" label={t("containers.docker.runModal.networkMode")} guideTopic="containerNetnsExits">
                <SelectMenu id="docker-run-netmode" variant="field" label={t("containers.docker.runModal.networkMode")}
                  value={customNetwork ? "$custom" : networkMode} options={networkChoices} searchable onChange={(value) => {
                    setCustomNetwork(value === "$custom");
                    setNetworkMode(value === "$custom" ? "" : value);
                  }} />
              </FormField>
              {customNetwork && <FormField htmlFor="docker-run-custom-network" label={t("containers.docker.runModal.networkCustom")}>
                <Input id="docker-run-custom-network" value={networkMode}
                  placeholder={t("containers.docker.runModal.networkModePlaceholder")}
                  onChange={(event) => setNetworkMode(event.currentTarget.value)} />
              </FormField>}
            </div>
            <FormField htmlFor="docker-run-extra-json" label={t("containers.docker.runModal.extraJson")} error={fieldErrors.json}>
              <textarea
                id="docker-run-extra-json"
                rows={5} aria-invalid={Boolean(fieldErrors.json)}
                aria-describedby={fieldErrors.json ? "docker-run-extra-json-error" : undefined}
                value={extraJson}
                placeholder={t("containers.docker.runModal.extraJsonPlaceholder")}
                onChange={(event) => setExtraJson(event.currentTarget.value)}
                className="w-full rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-xs text-ink outline-none placeholder:text-hint aria-invalid:border-danger focus:border-accent focus:ring-3 focus:ring-accent/10"
              />
              <p className="text-xs text-hint">{t("containers.docker.runModal.extraJsonHint")}</p>
            </FormField>
          </div>
        )}

        {formError ? <FormError>{formError}</FormError> : null}
      </form>
    </ModalDialog>
  );
}

function KeyValueEditorSection({
  title,
  rows,
  invalidRows,
  keyPlaceholder,
  valuePlaceholder,
  onChange,
}: {
  title: string;
  rows: KeyValueDraftRow[];
  invalidRows: ReadonlySet<string>;
  keyPlaceholder: string;
  valuePlaceholder: string;
  onChange: (next: KeyValueDraftRow[]) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-2 border-t border-hairline pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink">{title}</span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onChange([...rows, nextKvRow()])}
        >
          <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
          <span>{t("containers.docker.runModal.addRow")}</span>
        </Button>
      </div>

      {rows.length > 0 ? (
        <div className="space-y-2">
          {rows.map((row) => (
            <div key={row.uid} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
              <Input
                aria-label={keyPlaceholder} aria-invalid={invalidRows.has(row.uid)}
                aria-describedby={invalidRows.has(row.uid) ? `${row.uid}-error` : undefined}
                value={row.key}
                placeholder={keyPlaceholder}
                onChange={(event) => {
                  const val = event.currentTarget.value;
                  onChange(rows.map((item) => (item.uid === row.uid ? { ...item, key: val } : item)));
                }}
              />
              <Input
                aria-label={valuePlaceholder}
                value={row.value}
                placeholder={valuePlaceholder}
                onChange={(event) => {
                  const val = event.currentTarget.value;
                  onChange(
                    rows.map((item) => (item.uid === row.uid ? { ...item, value: val } : item)),
                  );
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("containers.docker.runModal.removeRow")}
                onClick={() => onChange(rows.filter((item) => item.uid !== row.uid))}
              >
                <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
              </Button>
              {invalidRows.has(row.uid) && <div className="col-span-3">
                <FormError id={`${row.uid}-error`}>{t("containers.docker.runModal.validation.rowKey")}</FormError>
              </div>}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
