import { classifyWriteError } from "../domain/concurrency.ts";

// The caller decides whether to reload or reconcile. Never replay an ambiguous write.
export async function executeOptimisticWrite<T>(write: () => Promise<T>) {
  try {
    return { kind: "success", data: await write() } as const;
  } catch (error) {
    return { kind: classifyWriteError(error), error } as const;
  }
}
