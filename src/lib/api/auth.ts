import { loginHandler } from "@landscape-router/types/api/auth/auth.ts";
import type { NormalizedApiError } from "./client";
import { sessionManager } from "./session";

function authError(error: Partial<NormalizedApiError>) {
  switch (error.errorId) {
    case "auth.invalid_credentials":
      return "invalidCredentials";
    case "auth.too_many_attempts":
      return "tooManyAttempts";
    case "auth.invalid_token":
    case "auth.unauthorized":
    case "auth.missing_header":
    case "auth.invalid_format":
      return "invalidSession";
    case "auth.token_creation_failed":
      return "sessionFailed";
  }
  if (error.status === null) return "unreachable";
  if (error.status === 401) return "invalidCredentials";
  if (error.status === 429) return "tooManyAttempts";
  return "failed";
}

export type LoginError = ReturnType<typeof authError>;

// Do not retain passwords as mutation variables in the shared query cache.
export async function signIn(username: string, password: string, signal: AbortSignal): Promise<LoginError | null> {
  const generation = sessionManager.getGeneration();
  try {
    const result = await loginHandler({ username, password }, { signal });
    if (signal.aborted || generation !== sessionManager.getGeneration()) return "invalidSession";
    if (!result?.success || !sessionManager.setToken(result.token)) return "sessionFailed";
    return null;
  } catch (error) {
    return authError(error as Partial<NormalizedApiError>);
  }
}
