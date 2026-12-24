import { setupWorker } from "msw/browser";
import { loadLocalCapture } from "./scenarios";
import { handlers } from "./handlers";

export const worker = setupWorker(...handlers);

export async function startMockWorker(): Promise<void> {
  if (__VISTA_HAS_CAPTURE__) await loadLocalCapture();
  const swUrl = new URL("mockServiceWorker.js", new URL(import.meta.env.BASE_URL, document.baseURI));
  await worker.start({
    serviceWorker: {
      url: swUrl.pathname,
    },
    onUnhandledRequest(request, print) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/")) {
        print.error();
      }
    },
  });
}
