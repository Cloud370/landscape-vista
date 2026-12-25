import {
  buildLandscapeWsUrl, nextReconnectDelayMs, shouldReconnectClose,
  type LandscapeWsEndpoint, type ReconnectOptions,
} from "../domain/ws.ts";
import { sessionManager } from "./session.ts";

export type { LandscapeWsEndpoint } from "../domain/ws.ts";

function connect(endpoint: LandscapeWsEndpoint) {
  return new WebSocket(buildLandscapeWsUrl(endpoint, {
    origin: window.location.origin, token: sessionManager.getToken(),
  }));
}

function onSessionEnd(close: () => void) {
  const generation = sessionManager.getGeneration();
  return sessionManager.subscribe(() => {
    if (generation !== sessionManager.getGeneration() || !sessionManager.getToken()) close();
  });
}

export function openLandscapeWebSocket(endpoint: LandscapeWsEndpoint): WebSocket {
  const socket = connect(endpoint);
  const unsubscribe = onSessionEnd(() => {
    unsubscribe();
    socket.close();
  });
  socket.addEventListener("close", unsubscribe, { once: true });
  return socket;
}

type SocketState = "connecting" | "open" | "reconnecting" | "closed";
type SocketData = Parameters<WebSocket["send"]>[0];

export interface ManagedOptions extends ReconnectOptions {
  reconnect?: boolean;
  onOpen?: () => void;
  onMessage?: (event: MessageEvent) => void;
  onClose?: (event: CloseEvent) => void;
  onError?: (error: unknown) => void;
}

export function createManagedWebSocket(endpoint: LandscapeWsEndpoint, options: ManagedOptions = {}) {
  const reconnect = options.reconnect ?? endpoint.kind !== "pty";
  let socket: WebSocket | null = connect(endpoint);
  let state: SocketState = "connecting";
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = onSessionEnd(close);

  function detach(current: WebSocket) {
    current.onopen = current.onmessage = current.onclose = current.onerror = null;
    socket = null;
  }

  function close() {
    if (state === "closed") return;
    state = "closed";
    unsubscribe();
    clearTimeout(timer);
    timer = undefined;
    if (socket) {
      const current = socket;
      detach(current);
      current.close();
    }
  }

  function retry() {
    timer = undefined;
    if (state !== "reconnecting") return;
    try {
      socket = connect(endpoint);
      state = "connecting";
      listen(socket);
    } catch (error) {
      close();
      options.onError?.(error);
    }
  }

  function listen(current: WebSocket) {
    current.onopen = () => {
      if (socket !== current) return;
      state = "open";
      attempt = 0;
      options.onOpen?.();
    };
    current.onmessage = (event) => {
      if (socket === current) options.onMessage?.(event);
    };
    current.onerror = (event) => {
      if (socket === current) options.onError?.(event);
    };
    current.onclose = (event) => {
      if (socket !== current) return;
      detach(current);
      if (reconnect && shouldReconnectClose(event.code, state === "closed")) {
        state = "reconnecting";
        timer = setTimeout(retry, nextReconnectDelayMs(attempt++, options));
      } else {
        close();
      }
      options.onClose?.(event);
    };
  }

  function sendRaw(data: SocketData) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(data);
    return true;
  }

  listen(socket);
  return {
    sendRaw,
    sendJson(value: unknown) {
      const data = JSON.stringify(value);
      return data !== undefined && sendRaw(data);
    },
    close,
    getState: () => state,
  };
}
