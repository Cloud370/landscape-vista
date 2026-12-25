import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { setAxiosInstance } from "@landscape-router/types/mutator.ts";
import { sessionManager } from "./session.ts";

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

interface ApiErrorBody {
  error_id?: string;
  message?: string;
  args?: Record<string, unknown>;
}

async function parseErrorBody(raw: unknown): Promise<ApiErrorBody | null> {
  if (raw instanceof Blob) {
    try {
      const parsed: unknown = JSON.parse(await raw.text());
      return parsed && typeof parsed === "object" ? (parsed as ApiErrorBody) : null;
    } catch {
      return null;
    }
  }
  return raw && typeof raw === "object" ? (raw as ApiErrorBody) : null;
}

apiHttp.interceptors.response.use(
  (response) => {
    const refreshed = response.headers["x-refresh-token"];
    const reqGen = (response.config as RequestWithGeneration)._vistaGeneration;
    if (typeof refreshed === "string" && refreshed.length > 0 && reqGen !== undefined) {
      sessionManager.applyRefreshedToken(refreshed, reqGen);
    }
    return response.data;
  },
  async (error: AxiosError<ApiErrorBody | Blob>) => {
    const status = error.response?.status ?? null;
    const reqGen = (error.config as RequestWithGeneration | undefined)?._vistaGeneration;
    if (status === 401 && reqGen !== undefined) {
      sessionManager.expire(reqGen, error.config?.headers.Authorization);
    }
    const payload = await parseErrorBody(error.response?.data);
    const normalized: NormalizedApiError = {
      status,
      errorId: typeof payload?.error_id === "string" ? payload.error_id : null,
      message: typeof payload?.message === "string" ? payload.message : (error.message ?? "Request failed"),
      args: payload?.args && typeof payload.args === "object" ? payload.args : undefined,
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

export function pathSegment(value: string) {
  if (!value.trim() || value === "." || value === "..") throw new TypeError("Invalid path segment");
  return encodeURIComponent(value);
}

// The interceptor already yields the response body. Binary downloads have no SDK data envelope.
export function fetchBinaryBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  return apiHttp.get<Blob, Blob>(url, { responseType: "blob", signal });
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

// A compiled-out service is different from an installed service that failed.
export async function capabilityReading<T>(request: Promise<T>, signal?: AbortSignal): Promise<T | null> {
  try {
    const value = await request;
    signal?.throwIfAborted();
    return value ?? null;
  } catch (error) {
    const status = (error as NormalizedApiError | null)?.status;
    if (!signal?.aborted && (status === 404 || status === 501)) return null;
    throw error;
  }
}
