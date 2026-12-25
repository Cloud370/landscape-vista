import { getWanLinkRuntimeStatus, listWanLinks } from "@landscape-router/types/api/wan-link/wan-link.ts";
import { hasWanSession } from "../domain/wan.ts";
import { optionalReading } from "./client.ts";

export async function fetchWanReadings(signal?: AbortSignal) {
  const links = await listWanLinks({ signal });
  signal?.throwIfAborted();
  const runtimes = await Promise.all(links.flatMap((link) => {
    if (!link.id || !hasWanSession(link)) return [];
    const id = link.id;
    return optionalReading(getWanLinkRuntimeStatus(id, { signal }), signal).then((value) => [id, value] as const);
  }));
  return { links, runtimes: Object.fromEntries(runtimes) };
}
