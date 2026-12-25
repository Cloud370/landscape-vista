import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { setAxiosInstance } from "@landscape-router/types/mutator.ts";
import { sessionManager } from "./session";

export interface NormalizedApiError {
  status: number | null;
  errorId: string | null;
  message: string;
  args?: Record<string, unknown>;
}

interface RequestWithGeneration extends InternalAxiosRequestConfig {
  _vistaGeneration?: number;
}

export const apiHttp = axios.create({
  timeout: 20_000,
});

apiHttp.interceptors.request.use((config: RequestWithGeneration) => {
  if (!config.url?.startsWith("/api/v1/")) return config;
  const token = sessionManager.getToken();
  if (token) {
    config._vistaGeneration = sessionManager.getGeneration();
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiHttp.interceptors.response.use(
  (response) => {
    const refreshed = response.headers["x-refresh-token"];
    const reqGen = (response.config as RequestWithGeneration)._vistaGeneration;
    if (typeof refreshed === "string" && refreshed.length > 0 && reqGen !== undefined) {
      sessionManager.applyRefreshedToken(refreshed, reqGen);
    }
    return response.data;
  },
  (error: AxiosError<{ error_id?: string; message?: string; args?: Record<string, unknown> }>) => {
    const status = error.response?.status ?? null;
    const reqGen = (error.config as RequestWithGeneration | undefined)?._vistaGeneration;
    if (status === 401 && reqGen !== undefined) {
      sessionManager.expire(reqGen, error.config?.headers.Authorization);
    }
    const payload = error.response?.data;
    const normalized: NormalizedApiError = {
      status,
      errorId: payload?.error_id ?? null,
      message: payload?.message ?? error.message ?? "Request failed",
      args: payload?.args,
    };
    return Promise.reject(normalized);
  },
);

let initialized = false;

export function initApiClient(): void {
  if (initialized) return;
  setAxiosInstance(apiHttp);
  initialized = true;
}

// Optional telemetry must not hide an expired session or a cancelled query.
export async function optionalReading<T>(request: Promise<T>, signal?: AbortSignal): Promise<T | null> {
  try {
    return (await request) ?? null;
  } catch (error) {
    if (signal?.aborted || (error as NormalizedApiError).status === 401) throw error;
    return null;
  }
}
