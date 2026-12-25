/**
 * Pure matching utilities for Vista collection views.
 * Handles IPv4/IPv6 prefix & substring matching, separator-insensitive MAC matching,
 * case-insensitive CJK/Latin text matching, and numeric IPv4 sorting.
 */

export function normalizeMacForSearch(value: string): string {
  return value.trim().toLowerCase().replace(/[:.\-\s]/g, "");
}

export function matchesMac(candidate: string | null | undefined, needle: string): boolean {
  if (!candidate) return false;
  const normNeedle = normalizeMacForSearch(needle);
  if (normNeedle.length < 2 || !/^[0-9a-f]+$/.test(normNeedle)) return false;
  const normCandidate = normalizeMacForSearch(candidate);
  return normCandidate.includes(normNeedle);
}

export function matchesIp(candidate: string | null | undefined, needle: string): boolean {
  if (!candidate) return false;
  const cleanNeedle = needle.trim().toLowerCase();
  if (!cleanNeedle) return false;
  const cleanCandidate = candidate.trim().toLowerCase();
  const hostOnly = cleanCandidate.split("/")[0] ?? cleanCandidate;
  return hostOnly.startsWith(cleanNeedle) || hostOnly.includes(cleanNeedle);
}

export function matchesText(candidate: string | null | undefined, needle: string): boolean {
  if (!candidate) return false;
  const cleanNeedle = needle.trim().toLowerCase();
  if (!cleanNeedle) return false;
  return candidate.toLowerCase().includes(cleanNeedle);
}

export interface SearchableRowFields {
  texts?: readonly (string | null | undefined)[];
  ips?: readonly (string | null | undefined)[];
  macs?: readonly (string | null | undefined)[];
}

export function matchesRowTerm(fields: SearchableRowFields, term: string): boolean {
  const clean = term.trim();
  if (!clean) return true;
  if (fields.texts?.some((value) => matchesText(value, clean))) return true;
  if (fields.ips?.some((value) => matchesIp(value, clean))) return true;
  if (fields.macs?.some((value) => matchesMac(value, clean))) return true;
  return false;
}

/**
 * Converts a canonical IPv4 dotted quad to an unsigned 32-bit integer for natural numeric ordering
 * (e.g. `192.0.2.2` before `192.0.2.12`). Returns `null` for non-IPv4 strings.
 */
export function ipv4ToSortableNumber(ip: string): number | null {
  const trimmed = ip.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = result * 256 + octet;
  }
  return result;
}
