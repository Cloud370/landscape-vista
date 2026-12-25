export function classifyWriteError(error: unknown) {
  if (!error || typeof error !== "object" || !("status" in error)) return "error";
  if (error.status === 409) {
    const id = "errorId" in error ? error.errorId : null;
    return id === "config.conflict" || id === "lan_ipv6.config_conflict" ? "stale" : "conflict";
  }
  return error.status === 400 || error.status === 422 ? "validation" : "error";
}

export function isStaleConfigConflict(error: unknown) {
  return classifyWriteError(error) === "stale";
}

export function isDomainConflict(error: unknown) {
  return classifyWriteError(error) === "conflict";
}

export type Patch<T> = T extends readonly unknown[] ? T
  : T extends object ? { [K in keyof T]?: Patch<T[K]> } : T;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Copy both inputs, including untouched subtrees and whole replacement arrays.
function mergeValue(original: unknown, patch: unknown): unknown {
  const value = patch === undefined ? original : patch;
  if (Array.isArray(value)) return value.map((item) => mergeValue(undefined, item));
  if (value === null || typeof value !== "object") return value;
  if (!isPlainObject(value)) throw new TypeError("Expected a plain JSON object");

  const base = patch !== undefined && isPlainObject(original) ? original : {};
  const merged: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(value)])) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const before = Object.hasOwn(base, key) ? base[key] : undefined;
    const edit = Object.hasOwn(value, key) ? value[key] : undefined;
    if (before !== undefined || edit !== undefined) merged[key] = mergeValue(before, edit);
  }
  return merged;
}

export function mergePreservingUnknown<T extends object>(original: T, patch: Patch<T>): T {
  return mergeValue(original, patch) as T;
}

// GET and PUT use different section names, except for metric and monitor settings.
const writeFields = {
  config: "config", time: "new_time", lan_hostname: "new_lan_hostname", cache: "new_cache",
  doh: "new_doh", gateway: "new_gateway", ui: "new_ui",
} as const;

export type ConfigField = keyof typeof writeFields;

export function withExpectedHash<K extends ConfigField, T extends { hash: string } & Record<K, object>>(
  original: T, section: K, patch: Patch<T[K]>,
) {
  if (!isPlainObject(original) || typeof original.hash !== "string" || !original.hash ||
    !Object.hasOwn(writeFields, section) || !isPlainObject(original[section])) {
    throw new TypeError("Missing configuration section or hash");
  }
  const { hash, [section]: config, ...rest } = mergeValue(original, { [section]: patch }) as T;
  const field = { [writeFields[section]]: config } as Record<typeof writeFields[K], T[K]>;
  return { ...rest, ...field, expected_hash: hash };
}

export function withUpdateAt<T extends { update_at?: number }>(original: T, patch: Patch<T>) {
  const version = original.update_at;
  if (!isPlainObject(original) || version === undefined || !Number.isFinite(version)) throw new TypeError("Missing update_at");
  return { ...mergePreservingUnknown(original, patch), update_at: version };
}
