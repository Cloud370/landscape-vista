import { useEffect, useId, useMemo, useState } from "react";
import { RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { useToast } from "@/components/ui/toast";
import { invalidateDnsCache, refreshDnsCache } from "@/lib/api/dns";
import { looksLikeDomain, normalizeDomainInput } from "@/lib/domain/overview";
import type { DnsFlowLane } from "./dns-workbench-model";

type RecordType = Parameters<typeof invalidateDnsCache>[0]["record_type"];
type CacheActionResult = Awaited<ReturnType<typeof invalidateDnsCache>>;
type CacheInspectionData = Extract<CacheActionResult, { kind: "success" }>["data"];

interface DnsCacheModalProps {
  open: boolean;
  defaultDomain: string;
  defaultFlowId: number;
  flowLanes: readonly DnsFlowLane[];
  onOpenChange: (open: boolean) => void;
}

export function DnsCacheModal({
  open,
  defaultDomain,
  defaultFlowId,
  flowLanes,
  onOpenChange,
}: DnsCacheModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const baseId = useId();

  const [domain, setDomain] = useState(defaultDomain);
  const [flowId, setFlowId] = useState(defaultFlowId);
  const [recordType, setRecordType] = useState<RecordType>("A");
  const [applyFilter, setApplyFilter] = useState(true);
  const [busyAction, setBusyAction] = useState<"invalidate" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inspection, setInspection] = useState<CacheInspectionData | null>(null);

  useEffect(() => {
    if (!open) return;
    setDomain(defaultDomain);
    setFlowId(defaultFlowId);
    setError(null);
    setInspection(null);
    setBusyAction(null);
  }, [open, defaultDomain, defaultFlowId]);

  const flowOptions = useMemo(
    () =>
      flowLanes.map((lane) => ({
        value: String(lane.flowId),
        label: lane.isDefault
          ? t("networkDns.flows.defaultName")
          : lane.flowName
            ? t("networkDns.flows.customNamed", { id: lane.flowId, name: lane.flowName })
            : t("networkDns.flows.customName", { id: lane.flowId }),
      })),
    [flowLanes, t],
  );

  const recordOptions = useMemo<SegmentedOption<RecordType>[]>(
    () => [
      { value: "A", label: "A" },
      { value: "AAAA", label: "AAAA" },
      { value: "HTTPS", label: "HTTPS" },
    ],
    [],
  );

  const runAction = async (mode: "invalidate" | "refresh") => {
    if (busyAction) return;
    const normalized = normalizeDomainInput(domain);
    if (!looksLikeDomain(normalized)) {
      setError(t("networkDns.probe.invalidDomain"));
      return;
    }

    setError(null);
    setBusyAction(mode);
    const params = {
      flow_id: flowId,
      domain: normalized,
      record_type: recordType,
      apply_filter: applyFilter,
    };
    const res =
      mode === "invalidate"
        ? await invalidateDnsCache(params)
        : await refreshDnsCache(params);
    setBusyAction(null);

    if (res.kind === "success") {
      setInspection(res.data);
      notify(
        t(
          mode === "invalidate"
            ? "networkDns.cache.invalidatedToast"
            : "networkDns.cache.refreshedToast",
          { domain: normalized },
        ),
        "success",
      );
      return;
    }

    setError(t("networkDns.cache.failed"));
  };

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t("networkDns.cache.title")}
      description={t("networkDns.cache.desc")}
      closeLabel={t("forms.cancel")}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busyAction !== null}
            onClick={() => onOpenChange(false)}
          >
            {t("forms.cancel")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-action="cache-invalidate"
            disabled={busyAction !== null}
            onClick={() => void runAction("invalidate")}
          >
            <Trash2 className="size-3.5 text-danger" strokeWidth={1.8} aria-hidden="true" />
            <span>
              {t(
                busyAction === "invalidate"
                  ? "networkDns.cache.invalidating"
                  : "networkDns.cache.invalidate",
              )}
            </span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-action="cache-refresh"
            disabled={busyAction !== null}
            onClick={() => void runAction("refresh")}
          >
            <RefreshCw className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            <span>
              {t(
                busyAction === "refresh"
                  ? "networkDns.cache.refreshing"
                  : "networkDns.cache.refresh",
              )}
            </span>
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField
          htmlFor={`${baseId}-domain`}
          label={t("networkDns.cache.domain")}
          error={error ?? undefined}
        >
          <Input
            id={`${baseId}-domain`}
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={busyAction !== null}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${baseId}-domain-error` : undefined}
            value={domain}
            onChange={(event) => {
              setDomain(event.target.value);
              if (error) setError(null);
            }}
            placeholder={t("networkDns.cache.domainPlaceholder")}
          />
        </FormField>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-ink">
              {t("networkDns.cache.flow")}
            </span>
            <SelectMenu
              label={t("networkDns.cache.flow")}
              value={String(flowId)}
              options={flowOptions}
              onChange={(next) => setFlowId(Number(next))}
              disabled={busyAction !== null}
            />
          </div>

          <div className="space-y-1">
            <span className="block text-xs font-medium text-ink">
              {t("networkDns.cache.recordType")}
            </span>
            <SegmentedControl
              options={recordOptions}
              value={recordType}
              onChange={setRecordType}
              ariaLabel={t("networkDns.cache.recordType")}
              disabled={busyAction !== null}
            />
          </div>
        </div>

        <div className="space-y-1 rounded-control border border-hairline bg-surface-subtle/25 p-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
            <input
              type="checkbox"
              disabled={busyAction !== null}
              checked={applyFilter}
              onChange={(event) => setApplyFilter(event.target.checked)}
              className="size-3.5 rounded accent-accent"
            />
            <span>{t("networkDns.cache.applyFilter")}</span>
          </label>
          <p className="pl-5 text-[0.6875rem] text-muted">
            {t("networkDns.cache.applyFilterHint")}
          </p>
        </div>

        {inspection ? (
          <div
            data-slot="dns-cache-inspection"
            className="space-y-2 rounded-control border border-hairline bg-surface-subtle/35 p-3 text-xs tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-ink">{t("networkDns.cache.resultTitle")}</span>
              {inspection.query_filtered ? (
                <Badge variant="warn" size="sm">
                  {t("networkDns.probe.filteredFlag")}
                </Badge>
              ) : null}
            </div>

            <div className="space-y-1">
              <span className="text-[0.6875rem] text-muted">
                {t("networkDns.cache.recordsLabel")}
              </span>
              {inspection.records && inspection.records.length > 0 ? (
                <div className="space-y-0.5 font-mono text-[0.6875rem] text-ink">
                  {inspection.records.map((rec, idx) => (
                    <div key={idx}>
                      {t("networkDns.probe.recordItem", {
                        type: rec.rr_type,
                        data: rec.data,
                        ttl: rec.ttl,
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[0.6875rem] text-hint">{t("networkDns.cache.emptyRecords")}</p>
              )}
            </div>

            <div className="space-y-1 border-t border-hairline pt-2">
              <span className="text-[0.6875rem] text-muted">
                {t("networkDns.cache.cachedLabel")}
              </span>
              {inspection.cache_records && inspection.cache_records.length > 0 ? (
                <div className="space-y-0.5 font-mono text-[0.6875rem] text-ink">
                  {inspection.cache_records.map((rec, idx) => (
                    <div key={idx}>
                      {t("networkDns.probe.recordItem", {
                        type: rec.rr_type,
                        data: rec.data,
                        ttl: rec.ttl,
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[0.6875rem] text-hint">{t("networkDns.cache.emptyRecords")}</p>
              )}
            </div>
          </div>
        ) : null}

        {!inspection && error ? <FormError>{error}</FormError> : null}
      </div>
    </ModalDialog>
  );
}
