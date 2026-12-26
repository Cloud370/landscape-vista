import { useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { GatewayUpstreamConfig } from "@/lib/domain/domains";
import { Button } from "@/components/ui/button";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { SwitchRow } from "@/components/ui/switch";
import { defaultHealthCheck, newGatewayTarget } from "./gateway-model";

type GatewayInputProps = {
  label: string;
  value: string;
  onValue: (value: string) => void;
  placeholder?: string;
  error?: string;
  numeric?: boolean;
  sensitive?: boolean;
};

export function GatewayInput({ label, value, onValue, placeholder, error, numeric, sensitive }: GatewayInputProps) {
  const id = useId();
  return (
    <FormField htmlFor={id} label={label} error={error}>
      <Input
        id={id}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        type={sensitive ? "password" : "text"}
        inputMode={numeric ? "numeric" : undefined}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onValue(event.target.value)}
      />
    </FormField>
  );
}

function GatewayNumber({ value, onValue, ...props }: Omit<GatewayInputProps, "value" | "onValue" | "numeric"> & {
  value: number; onValue: (value: number) => void;
}) {
  const [draft, setDraft] = useState(() => Number.isFinite(value) ? String(value) : "");
  return <GatewayInput {...props} value={draft} numeric onValue={(next) => {
    setDraft(next);
    onValue(/^\d+$/.test(next) ? Number(next) : Number.NaN);
  }} />;
}

export function useGatewayRowKeys(length: number) {
  const nextKey = useRef(length);
  const [keys, setKeys] = useState(() => Array.from({ length }, (_, index) => index));
  return {
    keys,
    add() {
      const key = nextKey.current++;
      setKeys((current) => [...current, key]);
    },
    remove(index: number) { setKeys((current) => current.filter((_, at) => at !== index)); },
  };
}

const strategies = ["round_robin", "random", "consistent"] as const;

export function GatewayUpstreamFields({ upstream, http, issues, onChange }: {
  upstream: GatewayUpstreamConfig;
  http: boolean;
  issues: readonly string[];
  onChange: (upstream: GatewayUpstreamConfig) => void;
}) {
  const { t } = useTranslation();
  const balanceId = useId();
  const targets = useGatewayRowKeys(upstream.targets.length);
  const headers = useGatewayRowKeys(upstream.request_headers?.length ?? 0);
  const validation = (field: string, key: string) => issues.includes(field) ? t(`servicesGateway.editor.validation.${key}`) : undefined;

  function updateTarget(index: number, patch: Partial<GatewayUpstreamConfig["targets"][number]>) {
    onChange({ ...upstream, targets: upstream.targets.map((target, i) => i === index ? { ...target, ...patch } : target) });
  }

  function updateHeader(index: number, patch: Partial<NonNullable<GatewayUpstreamConfig["request_headers"]>[number]>) {
    onChange({
      ...upstream,
      request_headers: upstream.request_headers?.map((header, i) => i === index ? { ...header, ...patch } : header),
    });
  }

  return (
    <div className="space-y-3">
      <div className="grid items-start gap-x-4 gap-y-1 sm:grid-cols-2">
        <FormField
          htmlFor={balanceId}
          label={t("servicesGateway.editor.loadBalance")}
          guideTopic="gatewayUpstreamHeaders"
          guideFacts={[
            { label: t("servicesGateway.editor.servers"), value: String(upstream.targets.length) },
            { label: t("servicesGateway.editor.loadBalance"), value: t(`servicesGateway.balance.${upstream.load_balance ?? "round_robin"}`) },
          ]}
        >
          <SelectMenu
            id={balanceId}
            variant="field"
            label={t("servicesGateway.editor.loadBalance")}
            options={strategies.map((strategy) => ({ value: strategy, label: t(`servicesGateway.balance.${strategy}`) }))}
            value={upstream.load_balance ?? "round_robin"}
            onChange={(load_balance) => onChange({ ...upstream, load_balance })}
          />
        </FormField>
        <div className="sm:pt-6"><SwitchRow
          label={t("servicesGateway.editor.healthCheck")}
          info={t("servicesGateway.editor.healthCheckHint")}
          checked={upstream.health_check != null}
          onChange={(enabled) => onChange({ ...upstream, health_check: enabled ? defaultHealthCheck : null })}
        /></div>
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold">{t("servicesGateway.editor.servers")}</h4>
          <Button type="button" variant="secondary" size="xs"
            onClick={() => {
              targets.add();
              onChange({ ...upstream, targets: [...upstream.targets, newGatewayTarget()] });
            }}>
            <Plus className="size-3.5" aria-hidden="true" />
            {t("servicesGateway.editor.addServer")}
          </Button>
        </div>
        {issues.includes("targets") && <FormError>{t("servicesGateway.editor.validation.upstream")}</FormError>}
        {upstream.targets.map((target, index) => (
          <div key={targets.keys[index]} data-slot="proxy-server-fields" className="space-y-1 border-t border-hairline pt-2">
            <div className="grid items-start gap-2 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
              <div className="col-span-3 sm:col-span-1">
                <GatewayInput label={t("servicesGateway.editor.address")} value={target.address} placeholder="192.0.2.10"
                  error={validation(`targets.${index}.address`, "address")} onValue={(address) => updateTarget(index, { address })} />
              </div>
              <GatewayNumber label={t("servicesGateway.editor.port")} value={target.port}
                error={validation(`targets.${index}.port`, "port")} onValue={(port) => updateTarget(index, { port })} />
              <GatewayNumber label={t("servicesGateway.editor.weight")} value={target.weight ?? 1}
                error={validation(`targets.${index}.weight`, "weight")} onValue={(weight) => updateTarget(index, { weight })} />
              <Button type="button" variant="ghost" size="icon-sm" className="mt-7"
                aria-label={t("servicesGateway.editor.removeServer", { number: index + 1 })}
                onClick={() => {
                  targets.remove(index);
                  onChange({ ...upstream, targets: upstream.targets.filter((_, i) => i !== index) });
                }}>
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
            <div className="grid items-start gap-x-4 sm:grid-cols-2">
              <SwitchRow
                label={t("servicesGateway.editor.upstreamTls")}
                info={t("servicesGateway.editor.upstreamTlsHint")}
                checked={target.tls ?? false}
                onChange={(tls) => updateTarget(index, { tls })}
              />
              {target.tls && (
                <SwitchRow
                  label={t("servicesGateway.editor.skipVerify")}
                  info={t("servicesGateway.editor.skipVerifyHint")}
                  checked={target.skip_cert_verify ?? false}
                  onChange={(skip_cert_verify) => updateTarget(index, { skip_cert_verify })}
                />
              )}
            </div>
          </div>
        ))}
      </div>
      {http && (
        <details open={issues.some((issue) => issue.startsWith("request_headers")) || undefined}
          className="border-t border-hairline pt-2">
          <summary className="cursor-pointer rounded-control text-xs font-medium text-muted focus-visible:outline-accent">
            {t("servicesGateway.editor.headers", { count: upstream.request_headers?.length ?? 0 })}
          </summary>
          <p className="my-2 text-xs text-muted">{t("servicesGateway.editor.headersHint")}</p>
          <div className="mb-2 space-y-2">
            {upstream.request_headers?.map((header, index) => (
              <div key={headers.keys[index]} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2">
                <GatewayInput label={t("servicesGateway.editor.headerName")} value={header.name} error={validation(`request_headers.${index}.name`, "headerName")}
                  onValue={(name) => updateHeader(index, { name })} />
                <GatewayInput label={t("servicesGateway.editor.headerValue")} value={header.value} sensitive
                  onValue={(value) => updateHeader(index, { value })} />
                <Button type="button" variant="ghost" size="icon-sm" className="mt-7"
                  aria-label={t("servicesGateway.editor.removeHeader", { number: index + 1 })}
                  onClick={() => {
                    headers.remove(index);
                    onChange({ ...upstream, request_headers: upstream.request_headers?.filter((_, i) => i !== index) });
                  }}>
                  <X className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
          <Button type="button" variant="secondary" size="xs" onClick={() => onChange({
            ...upstream, request_headers: [...upstream.request_headers ?? [], { name: "", value: "" }],
          })}>
            <Plus className="size-3.5" aria-hidden="true" />
            {t("servicesGateway.editor.addHeader")}
          </Button>
        </details>
      )}
    </div>
  );
}
