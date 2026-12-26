import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { SelectMenu } from "@/components/ui/select-menu";
import { flowColorForId } from "@/lib/domain/flow-colors";
import { PolicyCatalogField } from "./PolicyCatalogField";
import type { DnsFlowLane } from "./dns-workbench-model";

export function dnsFlowOptions(lanes: readonly DnsFlowLane[], t: TFunction) {
  return lanes.map((lane) => ({
    value: String(lane.flowId),
    label: lane.isDefault ? `#0 ${t("networkDns.workbench.defaultFlow")}`
      : lane.flowName ? `#${lane.flowId} ${lane.flowName}` : `#${lane.flowId}`,
    icon: <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: lane.color }} />,
  }));
}

export function DnsFlowSelect({ id, label, value, lanes, onChange, disabled, invalid, allowCustom = false, variant = "field" }: {
  id?: string;
  label: string;
  value: string;
  lanes: readonly DnsFlowLane[];
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  allowCustom?: boolean;
  variant?: "compact" | "field";
}) {
  const { t } = useTranslation();
  const options = dnsFlowOptions(lanes, t);
  if (allowCustom && id) {
    return (
      <PolicyCatalogField id={id} label={label} value={value} options={options} onChange={onChange}
        disabled={disabled} invalid={invalid} describedBy={invalid ? `${id}-error` : undefined} />
    );
  }
  if (!options.some((option) => option.value === value)) {
    options.push({
      value, label: `#${value}`,
      icon: <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: flowColorForId(Number(value)) }} />,
    });
  }
  return (
    <SelectMenu id={id} variant={variant} searchable={variant === "field" ? true : undefined}
      label={label} value={value} options={options} disabled={disabled}
      aria-invalid={invalid} aria-describedby={invalid && id ? `${id}-error` : undefined} onChange={onChange} />
  );
}
