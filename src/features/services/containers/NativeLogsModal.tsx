import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, WrapText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { fetchNativeLogs } from "@/lib/api/containers";
import { cn } from "@/lib/utils";
import {
  summarizeLogTailPage,
  type NativeLogsResult,
} from "./containers-workbench-model";

const TAIL_BYTE_OPTIONS = ["65536", "262144", "1048576", "2097152"] as const;
const PAGE_SIZE_OPTIONS = ["50", "100", "200"] as const;

interface NativeLogsModalProps {
  open: boolean;
  target: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
}

export function NativeLogsModal({ open, target, onOpenChange }: NativeLogsModalProps) {
  const { t } = useTranslation();

  const [tailBytesStr, setTailBytesStr] = useState<(typeof TAIL_BYTE_OPTIONS)[number]>("262144");
  const [pageSizeStr, setPageSizeStr] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>("100");
  const [page, setPage] = useState(1);
  const [wrapLines, setWrapLines] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NativeLogsResult | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const tailBytes = Number(tailBytesStr);
  const pageSize = Number(pageSizeStr);

  const tailOptions = useMemo(
    () =>
      TAIL_BYTE_OPTIONS.map((value) => ({
        value,
        label: t(`containers.native.logsModal.tailOptions.${value}`),
      })),
    [t],
  );

  const pageSizeOptions = useMemo(
    () =>
      PAGE_SIZE_OPTIONS.map((value) => ({
        value,
        label: t(`containers.native.logsModal.pageSizeOptions.${value}`),
      })),
    [t],
  );

  const loadLogs = useCallback(
    async (
      id: string,
      opts: { tailBytes: number; page: number; pageSize: number },
      signal?: AbortSignal,
    ) => {
      setLoading(true);
      setError(null);
      try {
        const next = await fetchNativeLogs(id, opts, signal);
        if (signal?.aborted) return;
        setResult(next);
        if (next.pages > 0 && next.page !== opts.page) {
          setPage(next.page);
        }
      } catch {
        if (signal?.aborted) return;
        setError(t("containers.native.logsModal.error"));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (!open) return;
    setPage(1);
    setResult(null);
    setError(null);
  }, [open, target?.id]);

  useEffect(() => {
    if (!open || !target?.id) return;
    const controller = new AbortController();
    void loadLogs(target.id, { tailBytes, page, pageSize }, controller.signal);
    return () => controller.abort();
  }, [open, target?.id, tailBytes, page, pageSize, refreshNonce, loadLogs]);

  const summary = useMemo(
    () => (result ? summarizeLogTailPage(result, tailBytes) : null),
    [result, tailBytes],
  );

  const pageText = useMemo(() => (result ? result.lines.join("\n") : ""), [result]);

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t("containers.native.logsModal.title", { name: target?.name ?? "" })}
      description={t("containers.native.logsModal.description")}
      closeLabel={t("containers.native.logsModal.close")}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-action="logs-older-page"
              disabled={loading || !summary?.canGoOlder}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              <span>{t("containers.native.logsModal.older")}</span>
            </Button>

            <span
              data-slot="native-logs-pager"
              className="px-1.5 font-mono text-xs text-muted tabular-nums"
            >
              {summary && summary.pages > 0
                ? t("containers.native.logsModal.pageIndicator", {
                    page: summary.page,
                    pages: summary.pages,
                  })
                : t("containers.native.logsModal.pageEmpty")}
            </span>

            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-action="logs-newer-page"
              disabled={loading || !summary?.canGoNewer}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <span>{t("containers.native.logsModal.newer")}</span>
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>

            {summary && summary.page > 1 ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={loading}
                onClick={() => setPage(1)}
              >
                {t("containers.native.logsModal.latest")}
              </Button>
            ) : null}
          </div>

          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            {t("containers.native.logsModal.close")}
          </Button>
        </div>
      }
    >
      <div data-slot="native-logs-viewer" className="space-y-3">
        {/* Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <SelectMenu
              label={t("containers.native.logsModal.tailSizeLabel")}
              value={tailBytesStr}
              options={tailOptions}
              onChange={(next) => {
                setTailBytesStr(next);
                setPage(1);
              }}
            />
            <SelectMenu
              label={t("containers.native.logsModal.pageSizeLabel")}
              value={pageSizeStr}
              options={pageSizeOptions}
              onChange={(next) => {
                setPageSizeStr(next);
                setPage(1);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant={wrapLines ? "subtle" : "ghost"}
              size="xs"
              aria-pressed={wrapLines}
              onClick={() => setWrapLines((prev) => !prev)}
            >
              <WrapText className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>
                {t(
                  wrapLines
                    ? "containers.native.logsModal.wrapOn"
                    : "containers.native.logsModal.wrapOff",
                )}
              </span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={loading}
              onClick={() => setRefreshNonce((n) => n + 1)}
            >
              <RefreshCw
                className={cn("size-3.5", loading && "motion-safe:animate-spin")}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("containers.native.logsModal.refresh")}</span>
            </Button>

            {pageText ? (
              <CopyChip
                value={pageText}
                display={t("containers.native.logsModal.copyPage")}
                copyLabel={t("containers.native.logsModal.copyPage")}
                copiedLabel={t("collection.copied")}
                size="sm"
              />
            ) : null}
          </div>
        </div>

        {/* Honest Tail Limit / Line Count Banner */}
        {summary ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {summary.atLimit ? (
                <Tooltip content={t("containers.native.logsModal.atLimitTooltip")}>
                  <Badge data-slot="logs-at-limit-badge" variant="warn" size="sm" dot>
                    {t("containers.native.logsModal.atLimitBadge")}
                  </Badge>
                </Tooltip>
              ) : (
                <Badge variant="neutral" size="sm">
                  {t("containers.native.logsModal.withinLimitBadge")}
                </Badge>
              )}
            </div>
            <span className="font-mono text-[0.6875rem] text-hint tabular-nums">
              {t("containers.native.logsModal.lineCount", { count: summary.lineCount })}
            </span>
          </div>
        ) : null}

        {/* Log Viewport */}
        {error ? (
          <div className="rounded-control border border-danger/25 bg-danger-soft/50 p-4">
            <FormError>{error}</FormError>
          </div>
        ) : loading && !result ? (
          <div className="rounded-control border border-hairline bg-surface-subtle/40 px-4 py-12 text-center text-xs text-muted">
            {t("containers.native.logsModal.loading")}
          </div>
        ) : !result || result.lines.length === 0 ? (
          <div className="rounded-control border border-dashed border-hairline bg-surface-subtle/30 px-4 py-12 text-center text-xs text-hint">
            {t("containers.native.logsModal.empty")}
          </div>
        ) : (
          <div className="max-h-[22rem] overflow-auto rounded-control border border-hairline bg-canvas p-3 font-mono text-xs leading-5 text-ink">
            {result.lines.map((line, index) => (
              <div
                key={index}
                className={cn(
                  "flex gap-3",
                  wrapLines ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre",
                )}
              >
                <span className="w-8 shrink-0 select-none text-right text-hint tabular-nums">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">{line || " "}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
