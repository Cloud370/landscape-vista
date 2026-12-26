import type { LandscapePtySize, PtyInMessage, PtyOutMessage } from "@landscape-router/types/api/schemas/index.ts";
import { connectWebPty } from "./containers.ts";

interface PtyEvents {
  onOpen: () => void;
  onData: (bytes: Uint8Array) => void;
  onClose: (failed: boolean) => void;
}

function parsePtyFrame(raw: unknown): PtyOutMessage | null {
  if (typeof raw !== "string") return null;
  try {
    const frame: Partial<PtyOutMessage> | null = JSON.parse(raw);
    if (frame?.t === "data" && Array.isArray(frame.data) &&
      frame.data.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
      return { t: "data", data: frame.data };
    }
    if (frame?.t === "exit" && typeof frame.msg === "string") return { t: "exit", msg: frame.msg };
  } catch {
    // Ignore malformed traffic without displaying transport messages as shell output.
  }
  return null;
}

export function openRouterPty(cols: number, rows: number, events: PtyEvents, shell?: string) {
  const encoder = new TextEncoder();
  const socket = connectWebPty({ cols, rows, shell }, {
    reconnect: false,
    onOpen: events.onOpen,
    onMessage: ({ data }) => {
      const frame = parsePtyFrame(data);
      if (frame?.t === "data") events.onData(Uint8Array.from(frame.data));
      if (frame?.t === "exit") finish(false);
    },
    onClose: (event) => events.onClose(!event.wasClean || (event.code !== 1000 && event.code !== 1001)),
    onError: () => finish(true),
  });

  function finish(failed: boolean) {
    socket.close();
    events.onClose(failed);
  }

  function send(frame: PtyInMessage) {
    socket.sendJson(frame);
  }

  return {
    sendInput: (text: string) => send({ t: "data", data: Array.from(encoder.encode(text)) }),
    resize: (cols: number, rows: number) => {
      const size: LandscapePtySize = { cols, rows, pixel_width: 0, pixel_height: 0 };
      send({ t: "size", size });
    },
    close: socket.close,
  };
}
