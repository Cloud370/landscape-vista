interface SessionState {
  token: string | null;
  generation: number;
  expiresAtMs: number | null;
}

const STORAGE_KEY = "landscape_vista_token";

function decodeJwtExpMs(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(normalized)) as { exp?: unknown };
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

class SessionManager {
  private state: SessionState = {
    token: typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null,
    generation: 1,
    expiresAtMs: null,
  };

  constructor() {
    if (this.state.token) {
      this.state.expiresAtMs = decodeJwtExpMs(this.state.token);
    }
  }

  getToken(): string | null {
    return this.state.token;
  }

  getGeneration(): number {
    return this.state.generation;
  }

  setToken(token: string): void {
    this.state = {
      token,
      generation: this.state.generation + 1,
      expiresAtMs: decodeJwtExpMs(token),
    };
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, token);
    }
  }

  applyRefreshedToken(token: string, requestGeneration: number): void {
    if (requestGeneration !== this.state.generation) return;
    const nextExp = decodeJwtExpMs(token);
    if (
      this.state.expiresAtMs !== null &&
      nextExp !== null &&
      nextExp <= this.state.expiresAtMs
    ) {
      return;
    }
    this.state = {
      ...this.state,
      token,
      expiresAtMs: nextExp ?? this.state.expiresAtMs,
    };
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, token);
    }
  }

  clearIfGenerationMatches(requestGeneration: number): boolean {
    if (requestGeneration !== this.state.generation) return false;
    this.clear();
    return true;
  }

  clear(): void {
    this.state = {
      token: null,
      generation: this.state.generation + 1,
      expiresAtMs: null,
    };
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }
}

export const sessionManager = new SessionManager();
