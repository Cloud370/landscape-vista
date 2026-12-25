import type { QueryKey } from "@tanstack/react-query";
import { classifyWriteError } from "../domain/concurrency.ts";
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
