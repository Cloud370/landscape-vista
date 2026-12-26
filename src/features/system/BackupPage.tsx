import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArchiveRestore, Download, FileCheck2, FileDown } from "lucide-react";
import { SectionPage } from "@/components/layout/SectionSubNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError } from "@/components/ui/input";
import { KeyValueRow } from "@/components/ui/key-value-row";
import type { NormalizedApiError } from "@/lib/api/client";
import { exportRouterConfig, importRouterConfig } from "@/lib/api/system-config";
import { useRouterSystem } from "./useRouterSystemQuery";

type FileInfo = { filename: string; version: string };

function FileDetails({ filename, version }: FileInfo) {
  const { t } = useTranslation();
  return (
    <dl className="min-w-0 divide-y divide-hairline text-[13px]">
      <KeyValueRow label={t("backup.filename")} mono><bdi>{filename}</bdi></KeyValueRow>
      <KeyValueRow label={t("backup.version")} mono>{version}</KeyValueRow>
    </dl>
  );
}

function ExportCard() {
  const { t } = useTranslation();
  const { version } = useRouterSystem();
  const [last, setLast] = useState<FileInfo | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setFailed(false);
    try {
      const { content, version, filename } = await exportRouterConfig(controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(new Blob([content], { type: "application/toml" }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        link.click();
        setLast({ filename, version });
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      request.current = null;
      setPending(false);
    }
  }

  return (
    <Card padding="none" data-slot="config-export">
      <CardHeader actions={
        <Button type="button" variant="primary" size="sm" onClick={download} disabled={pending} data-action="export-config">
          <Download className="size-3.5" strokeWidth={1.7} />{t(pending ? "backup.exporting" : "backup.download")}
        </Button>
      }>
        <CardTitle icon={FileDown}>
          <GuideHoverCard
            topic="backupExportSnapshot"
            facts={[
              { label: t("about.version"), value: version ?? t("about.notReported") },
            ]}
          >
            {t("backup.export")}
          </GuideHoverCard>
        </CardTitle>
      </CardHeader>
      <div className="grid min-w-0 gap-2 p-4 text-[13px] leading-5 sm:px-5 sm:py-5">
        <p className="text-muted">{t(__VISTA_MOCK__ ? "backup.demoHint" : "backup.exportHint")}</p>
        {failed && <FormError>{t("backup.exportFailed")}</FormError>}
        {last && (
          <div data-slot="last-export" role="status" className="mt-2 border-t border-hairline pt-4">
            <p className="font-medium">{t("backup.lastExport")}</p>
            <FileDetails {...last} />
          </div>
        )}
      </div>
    </Card>
  );
}

type Restore =
  | { stage: "checking" | "writing"; filename: string }
  | { stage: "failed"; filename: string; message: string }
  | ({ stage: "validated"; file: File } & FileInfo);

function importError(error: unknown, uploadOnly: boolean) {
  const failure = error as NormalizedApiError | null;
  if (failure?.status === 413) return "backup.tooLarge";
  switch (failure?.errorId) {
    case "init_config.version_mismatch": return "backup.mismatch";
    case "init_config.invalid": return "backup.invalid";
    case "init_config.file_not_found":
    case "init_config.file_read_error": return "backup.unreadable";
    default: return uploadOnly ? "backup.checkFailed" : "backup.writeFailed";
  }
}

function RestoreCard() {
  const { t } = useTranslation();
  const { version } = useRouterSystem();
  const input = useRef<HTMLInputElement>(null);
  const [restore, setRestore] = useState<Restore | null>(null);
  const [staged, setStaged] = useState<FileInfo | null>(null);
  const busy = restore?.stage === "checking" || restore?.stage === "writing";
  const verified = restore?.stage === "validated" ? restore : null;

  async function upload(file: File, uploadOnly: boolean) {
    const filename = file.name;
    if (busy || (!uploadOnly && file !== verified?.file)) return;
    if (!/\.toml$/i.test(filename) || !file.size) {
      setRestore({ stage: "failed", filename, message: "backup.chooseToml" });
      return;
    }
    setRestore({ stage: uploadOnly ? "checking" : "writing", filename });
    const result = await importRouterConfig(file, { uploadOnly });
    if (result.kind !== "success") {
      setRestore({ stage: "failed", filename, message: importError(result.error, uploadOnly) });
    } else if (result.data.stage === "staged") {
      setStaged({ filename, version: result.data.version });
      setRestore(null);
    } else {
      setRestore({ stage: "validated", filename, version: result.data.version, file });
    }
  }

  const writeButton = (
    <Button type="button" size="sm" variant="primary" data-action="stage-config" disabled={!verified}>
      {t(restore?.stage === "writing" ? "backup.writing" : "backup.write")}
    </Button>
  );

  return (
    <Card padding="none" data-slot="config-restore" data-stage={restore?.stage ?? (staged ? "staged" : "idle")} aria-busy={busy}>
      <CardHeader>
        <CardTitle icon={ArchiveRestore}>
          <GuideHoverCard topic="initConfig" facts={[
            { label: t("about.version"), value: version ?? t("about.notReported") },
            { label: t("backup.applies"), value: t("backup.nextStart") },
          ]}>
            {t("backup.restore")}
          </GuideHoverCard>
        </CardTitle>
      </CardHeader>
      <div className="divide-y divide-hairline px-4 text-[13px] leading-5 sm:px-5">
        <div className="grid gap-3 py-4 sm:py-5">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1 sm:flex-1">
              <h3 className="font-medium">{t("backup.validate")}</h3>
              <p className="text-muted">
                {t("backup.validateHint", { version: version ?? t("about.notReported") })}
              </p>
            </div>
            <input type="file" accept=".toml" hidden ref={input} aria-label={t("backup.select")}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void upload(file, true);
              }} />
            <Button type="button" size="sm" data-action="select-config" disabled={busy} onClick={() => input.current?.click()}>
              <FileCheck2 className="size-3.5 text-muted" strokeWidth={1.6} />
              {t(restore?.stage === "checking" ? "backup.checking" : restore || staged ? "backup.replace" : "backup.select")}
            </Button>
          </div>
          <div aria-live="polite" className="empty:hidden">
            {restore?.stage === "failed" && <FormError>{t(restore.message)}</FormError>}
            {restore && ("version" in restore
              ? <FileDetails {...restore} />
              : <bdi className="font-mono text-xs text-muted [overflow-wrap:anywhere]">{restore.filename}</bdi>)}
          </div>
        </div>
        <div className="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:py-5">
          <div className="min-w-0 space-y-1 sm:flex-1">
            <h3 className="flex flex-wrap items-center gap-2 font-medium">
              {t("backup.prepare")}
              {verified ? <Badge variant="healthy" dot>{t("backup.valid")}</Badge> : null}
            </h3>
            {verified || !staged ? <p className="text-muted">{t("backup.prepareHint")}</p> : null}
          </div>
          {verified ? (
            <ConfirmDialog trigger={writeButton} title={t("backup.confirmTitle")} description={t("backup.confirmDescription")}
              confirmLabel={t("backup.confirm")} onConfirm={() => void upload(verified.file, false)}>
              <FileDetails {...verified} />
            </ConfirmDialog>
          ) : (!staged || restore) && writeButton}
        </div>
        {staged ? (
          <div data-slot="staged-config" role="status" className="space-y-1 py-4 sm:py-5">
            <Badge variant="healthy" dot>{t("backup.staged")}</Badge>
            <p className="text-muted">{t(__VISTA_MOCK__ ? "backup.demoStaged" : "backup.ready")}</p>
            <FileDetails {...staged} />
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function BackupPage() {
  return (
    <SectionPage>
      <ExportCard />
      <RestoreCard />
    </SectionPage>
  );
}
