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
  parseKeyValueRows,
  type DockerCmdSpec,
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
  onOpenChange: (open: boolean) => void;
}

export function DockerRunModal({ open, initialImage, onOpenChange }: DockerRunModalProps) {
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
  const [extraJson, setExtraJson] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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
    setExtraJson("");
    setFormError(null);
  }

  function handleOpenChange(next: boolean) {
    if (!next) resetForm();
    onOpenChange(next);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedImage = image.trim();
    const trimmedName = name.trim();
    if (!trimmedImage) {
      setFormError(t("containers.docker.runModal.validation.imageRequired"));
      return;
    }

    if (mode === "cmd") {
      const payload: DockerCmdSpec = {
        image_name: trimmedImage,
        ...(trimmedName ? { container_name: trimmedName } : {}),
        ...(entrypoint.trim() ? { entrypoint: entrypoint.trim() } : {}),
        ...(params.trim() ? { params: params.trim() } : {}),
        ...(restart !== "none" ? { restart } : {}),
        ...(restart === "on-failure" && /^\d+$/.test(restartRetries.trim())
          ? { restart_max_retries: Number(restartRetries.trim()) }
          : {}),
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
        handleOpenChange(false);
      } else {
        setFormError(formatContainerApiError(t, result.error));
      }
      return;
    }

    if (!trimmedName) {
      setFormError(t("containers.docker.runModal.validation.nameRequired"));
      return;
    }
    const spec = buildDockerRawSpec({
      image: trimmedImage,
      networkMode,
      extraJson,
    });
    if (!spec.ok) {
      setFormError(
        t(
          spec.code === "image"
            ? "containers.docker.runModal.validation.imageRequired"
            : "containers.docker.runModal.validation.invalidJson",
        ),
      );
      return;
    }

    setSubmitting(true);
    const result = await runDockerContainer(trimmedName, spec.body);
    setSubmitting(false);
    if (result.kind === "success") {
      notify(t("containers.toast.dockerRunCreated"), "success");
      handleOpenChange(false);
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
        <>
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
        </>
      }
    >
      <form id="docker-run-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted">
            {t("containers.docker.runModal.modeLabel")}
          </span>
          <SegmentedControl
            options={modeOptions}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setFormError(null);
            }}
            ariaLabel={t("containers.docker.runModal.modeLabel")}
            variant="field"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField htmlFor="docker-run-name" label={t("containers.docker.runModal.name")}>
            <Input
              id="docker-run-name"
              value={name}
              placeholder={t("containers.docker.runModal.namePlaceholder")}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </FormField>

          <FormField htmlFor="docker-run-image" label={t("containers.docker.runModal.image")}>
            <Input
              id="docker-run-image"
              value={image}
              placeholder={t("containers.docker.runModal.imagePlaceholder")}
              onChange={(event) => setImage(event.currentTarget.value)}
            />
          </FormField>
        </div>

        {mode === "cmd" ? (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                  value={params}
                  placeholder={t("containers.docker.runModal.paramsPlaceholder")}
                  onChange={(event) => setParams(event.currentTarget.value)}
                />
              </FormField>
            </div>

            <div className="grid items-start gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <span className="text-[13px] font-medium">
                  {t("containers.docker.runModal.restart")}
                </span>
                <SelectMenu
                  variant="field"
                  label={t("containers.docker.runModal.restart")}
                  value={restart}
                  options={restartOptions}
                  onChange={setRestart}
                />
              </div>

              {restart === "on-failure" ? (
                <FormField
                  htmlFor="docker-run-retries"
                  label={t("containers.docker.runModal.restartMaxRetries")}
                >
                  <Input
                    id="docker-run-retries"
                    type="number"
                    min={0}
                    max={100}
                    value={restartRetries}
                    onChange={(event) => setRestartRetries(event.currentTarget.value)}
                    className="w-28"
                  />
                </FormField>
              ) : null}
            </div>

            <KeyValueEditorSection
              title={t("containers.docker.runModal.ports")}
              rows={ports}
              keyPlaceholder={t("containers.docker.runModal.portsKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.portsValuePlaceholder")}
              onChange={setPorts}
            />

            <KeyValueEditorSection
              title={t("containers.docker.runModal.volumes")}
              rows={volumes}
              keyPlaceholder={t("containers.docker.runModal.volumesKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.volumesValuePlaceholder")}
              onChange={setVolumes}
            />

            <KeyValueEditorSection
              title={t("containers.docker.runModal.env")}
              rows={envRows}
              keyPlaceholder={t("containers.docker.runModal.envKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.envValuePlaceholder")}
              onChange={setEnvRows}
            />

            <KeyValueEditorSection
              title={t("containers.docker.runModal.labels")}
              rows={labelRows}
              keyPlaceholder={t("containers.docker.runModal.labelsKeyPlaceholder")}
              valuePlaceholder={t("containers.docker.runModal.labelsValuePlaceholder")}
              onChange={setLabelRows}
            />
          </div>
        ) : (
          <div className="space-y-3.5">
            <FormField
              htmlFor="docker-run-netmode"
              label={t("containers.docker.runModal.networkMode")}
            >
              <Input
                id="docker-run-netmode"
                value={networkMode}
                placeholder={t("containers.docker.runModal.networkModePlaceholder")}
                onChange={(event) => setNetworkMode(event.currentTarget.value)}
              />
            </FormField>

            <div className="grid gap-1.5">
              <label htmlFor="docker-run-extra-json" className="text-[13px] font-medium">
                {t("containers.docker.runModal.extraJson")}
              </label>
              <textarea
                id="docker-run-extra-json"
                rows={5}
                value={extraJson}
                placeholder={t("containers.docker.runModal.extraJsonPlaceholder")}
                onChange={(event) => setExtraJson(event.currentTarget.value)}
                className="w-full rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-xs text-ink outline-none placeholder:text-hint focus:border-accent focus:ring-3 focus:ring-accent/10"
              />
              <p className="text-xs text-hint">{t("containers.docker.runModal.extraJsonHint")}</p>
            </div>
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
  keyPlaceholder,
  valuePlaceholder,
  onChange,
}: {
  title: string;
  rows: KeyValueDraftRow[];
  keyPlaceholder: string;
  valuePlaceholder: string;
  onChange: (next: KeyValueDraftRow[]) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-2 rounded-control border border-hairline bg-surface-subtle/30 p-3">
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
            <div key={row.uid} className="flex items-center gap-2">
              <Input
                aria-label={keyPlaceholder}
                value={row.key}
                placeholder={keyPlaceholder}
                className="flex-1"
                onChange={(event) => {
                  const val = event.currentTarget.value;
                  onChange(rows.map((item) => (item.uid === row.uid ? { ...item, key: val } : item)));
                }}
              />
              <Input
                aria-label={valuePlaceholder}
                value={row.value}
                placeholder={valuePlaceholder}
                className="flex-1"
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
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
