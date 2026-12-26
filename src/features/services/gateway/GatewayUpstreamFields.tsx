import { useId } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { GatewayUpstreamConfig } from "@/lib/domain/domains";
import { Button } from "@/components/ui/button";
import { FormField, Input } from "@/components/ui/input";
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

function displayNumber(value: number) {
  return Number.isFinite(value) ? String(value) : "";
}

function inputNumber(value: string) {
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

const strategies = ["round_robin", "random", "consistent"] as const;

export function GatewayUpstreamFields({ upstream, http, onChange }: {
  upstream: GatewayUpstreamConfig;
  http: boolean;
  onChange: (upstream: GatewayUpstreamConfig) => void;
}) {
  const { t } = useTranslation();
  const balanceId = useId();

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
        <FormField htmlFor={balanceId} label={t("servicesGateway.editor.loadBalance")}>
          <SelectMenu
            id={balanceId}
            variant="field"
            label={t("servicesGateway.editor.loadBalance")}
            options={strategies.map((strategy) => ({ value: strategy, label: t(`servicesGateway.balance.${strategy}`) }))}
            value={upstream.load_balance ?? "round_robin"}
            onChange={(load_balance) => onChange({ ...upstream, load_balance })}
          />
        </FormField>
        <SwitchRow
          label={t("servicesGateway.editor.healthCheck")}
          info={t("servicesGateway.editor.healthCheckHint")}
          checked={upstream.health_check != null}
          onChange={(enabled) => onChange({ ...upstream, health_check: enabled ? defaultHealthCheck : null })}
        />
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold">{t("servicesGateway.editor.servers")}</h4>
          <Button type="button" variant="secondary" size="xs"
            onClick={() => onChange({ ...upstream, targets: [...upstream.targets, newGatewayTarget()] })}>
            <Plus className="size-3.5" aria-hidden="true" />
            {t("servicesGateway.editor.addServer")}
          </Button>
        </div>
        {upstream.targets.map((target, index) => (
          <div key={index} data-slot="proxy-server-fields" className="space-y-1 border-t border-hairline pt-2">
            <div className="grid items-start gap-2 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
              <div className="col-span-3 sm:col-span-1">
                <GatewayInput label={t("servicesGateway.editor.address")} value={target.address} placeholder="192.0.2.10"
                  onValue={(address) => updateTarget(index, { address })} />
              </div>
              <GatewayInput label={t("servicesGateway.editor.port")} value={displayNumber(target.port)} numeric
                onValue={(value) => updateTarget(index, { port: inputNumber(value) })} />
              <GatewayInput label={t("servicesGateway.editor.weight")} value={displayNumber(target.weight ?? 1)} numeric
                onValue={(value) => updateTarget(index, { weight: inputNumber(value) })} />
              <Button type="button" variant="ghost" size="icon-sm" className="mt-5"
                aria-label={t("servicesGateway.editor.removeServer", { number: index + 1 })}
                onClick={() => onChange({ ...upstream, targets: upstream.targets.filter((_, i) => i !== index) })}>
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
        <details className="border-t border-hairline pt-2">
          <summary className="cursor-pointer rounded-control text-xs font-medium text-muted focus-visible:outline-accent">
            {t("servicesGateway.editor.headers", { count: upstream.request_headers?.length ?? 0 })}
          </summary>
          <p className="my-2 text-xs text-muted">{t("servicesGateway.editor.headersHint")}</p>
          <div className="mb-2 space-y-2">
            {upstream.request_headers?.map((header, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2">
                <GatewayInput label={t("servicesGateway.editor.headerName")} value={header.name}
                  onValue={(name) => updateHeader(index, { name })} />
                <GatewayInput label={t("servicesGateway.editor.headerValue")} value={header.value} sensitive
                  onValue={(value) => updateHeader(index, { value })} />
                <Button type="button" variant="ghost" size="icon-sm" className="mt-5"
                  aria-label={t("servicesGateway.editor.removeHeader", { number: index + 1 })}
                  onClick={() => onChange({ ...upstream, request_headers: upstream.request_headers?.filter((_, i) => i !== index) })}>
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
