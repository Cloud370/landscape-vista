import {
  checkIfaceValidity, createDeviceTag, deleteDeviceTag, deleteEnrolledDevice, handleValidateIp,
  listDeviceTags, listEnrolledDevices, pushEnrolledDevice, updateDeviceTag, updateEnrolledDevice,
} from "@landscape-router/types/api/enrolled-devices/enrolled-devices.ts";
import { getLanDevices } from "@landscape-router/types/api/lan-devices/lan-devices.ts";
import { listLanNetworks } from "@landscape-router/types/api/lan-network/lan-network.ts";
import { getMetricStatus, getSrcIpStats } from "@landscape-router/types/api/metric/metric.ts";
import type { CreateDeviceTag, DeviceTag, EnrolledDevice, ValidateIpPayload } from "@landscape-router/types/api/schemas/index.ts";
import { getMetricConfigFast } from "@landscape-router/types/api/system-config/system-config.ts";
import { withUpdateAt } from "../domain/concurrency.ts";
import { buildDeviceInventory, type DeviceRecord, prepareDeviceBinding } from "../domain/devices.ts";
import { invalidationKeys } from "../query-keys.ts";
import { optionalReading } from "./client.ts";
import { executeOptimisticWrite } from "./concurrency.ts";

export async function fetchDeviceInventory(signal?: AbortSignal) {
  const options = { signal };
  const optional = <T>(request: Promise<T>) => optionalReading(request, signal);
  const [discovered, enrolled, tags, networks, stats, metricStatus, metricConfig] = await Promise.all([
    getLanDevices(options), listEnrolledDevices(options), optional(listDeviceTags(options)),
    optional(listLanNetworks(options)), optional(getSrcIpStats(options)), optional(getMetricStatus(options)),
    optional(getMetricConfigFast(options)),
  ]);
  signal?.throwIfAborted();
  return buildDeviceInventory({ discovered, enrolled, tags, networks, stats, metricStatus, metricConfig });
}

function write<T>(request: () => Promise<T>) {
  return executeOptimisticWrite(request, invalidationKeys.deviceBinding);
}

export async function saveEnrolledDevice(original: DeviceRecord["binding"], draft: Partial<EnrolledDevice>) {
  const { device, issues } = prepareDeviceBinding(original, draft);
  if (!device) return { kind: "validation", error: { issues } } as const;
  return write(() => device.id ? updateEnrolledDevice(device.id, device) : pushEnrolledDevice(device));
}

export const deleteEnrolledDeviceById = (id: string) => write(() => deleteEnrolledDevice(id));
export const validateEnrolledDeviceIp = (payload: ValidateIpPayload, signal?: AbortSignal) =>
  handleValidateIp(payload, { signal });
export const checkInvalidLanBindings = (lanNetworkId: string, signal?: AbortSignal) =>
  checkIfaceValidity(lanNetworkId, { signal });

export const createTag = (tag: CreateDeviceTag) => write(() => createDeviceTag(tag));
export const updateTag = (original: DeviceTag, patch: Partial<CreateDeviceTag>) =>
  write(() => updateDeviceTag(original.id, { ...withUpdateAt<DeviceTag>(original, patch), id: original.id }));
export const removeTag = (id: string) => write(() => deleteDeviceTag(id));
