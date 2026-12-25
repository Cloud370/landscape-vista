import type {
  ChangePasswordRequest, DashboardLayout, ImportInitConfigResponse,
} from "@landscape-router/types/api/schemas/index.ts";
import { mergePreservingUnknown, type Patch } from "./concurrency.ts";

export function passwordIssues({ current_password, new_password, confirm_password }: ChangePasswordRequest) {
  const issues: string[] = [];
  if (!current_password) issues.push("current_password");
  if (!new_password) issues.push("new_password");
  else {
    // Rust checks UTF-8 byte length and ASCII character classes. Spaces are significant.
    if (new TextEncoder().encode(new_password).length < 8 || !/[a-z]/.test(new_password)
      || !/[A-Z]/.test(new_password) || !/[0-9]/.test(new_password)) issues.push("auth.password_too_weak");
    if (new_password === current_password) issues.push("auth.password_same_as_old");
  }
  if (!confirm_password || new_password !== confirm_password) issues.push("auth.password_mismatch");
  return issues;
}

export function importOutcome(response: ImportInitConfigResponse) {
  return {
    stage: response.upload_only ? "validated" : "staged",
    version: response.version, filename: response.filename ?? null,
  } as const;
}

export function prepareDashboardLayout(original: DashboardLayout | null, patch: Patch<DashboardLayout>) {
  const base = original ?? { version: 1, updated_at: 0, widgets: [] };
  // Dashboard revisions are Unix milliseconds. Only a new layout starts at zero.
  return { ...mergePreservingUnknown<DashboardLayout>(base, patch), updated_at: base.updated_at };
}
