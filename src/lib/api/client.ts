import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { setAxiosInstance } from "@landscape-router/types/mutator.ts";
import { sessionManager } from "./session";

interface NormalizedApiError {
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
  const token = sessionManager.getToken();
  config._vistaGeneration = sessionManager.getGeneration();
  if (token) {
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
      sessionManager.clearIfGenerationMatches(reqGen);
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
