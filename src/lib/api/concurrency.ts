import type { QueryKey } from "@tanstack/react-query";
import { classifyWriteError } from "../domain/concurrency.ts";
import type { PreparedConfig } from "../domain/policy.ts";
import { queryClient } from "../query-client.ts";

// The caller decides whether to reload or reconcile. Never replay an ambiguous write.
export async function executeOptimisticWrite<T>(write: () => Promise<T>, invalidate: readonly QueryKey[] = []) {
  let data: T;
  try {
    data = await write();
  } catch (error) {
    return { kind: classifyWriteError(error), error } as const;
  }
  for (const queryKey of invalidate) void queryClient.invalidateQueries({ queryKey });
  return { kind: "success", data } as const;
}

export async function saveConfig<T>(
  prepared: PreparedConfig<T>, create: (data: T) => Promise<T>,
  update: (id: string, data: T & { id: string; update_at: number }) => Promise<T>, keys: readonly QueryKey[],
) {
  if (prepared.kind === "validation") return prepared;
  return executeOptimisticWrite(() => prepared.kind === "create"
    ? create(prepared.data) : update(prepared.data.id, prepared.data), keys);
}

// Landscape batch endpoints insert in one transaction. Never replay them row by row.
export async function importConfigs<T>(
  rows: T[], prepare: (original: null, draft: T) => PreparedConfig<T>,
  insertMany: (data: T[]) => Promise<void>, keys: readonly QueryKey[],
) {
  if (!Array.isArray(rows) || !rows.length) return { kind: "validation", error: { issues: ["rows"] } } as const;
  const data: T[] = [];
  for (const [index, row] of rows.entries()) {
    const prepared = prepare(null, row);
    if (prepared.kind === "validation") return { kind: "validation", error: { ...prepared.error, index } } as const;
    data.push(prepared.data);
  }
  return executeOptimisticWrite(() => insertMany(data), keys);
}
