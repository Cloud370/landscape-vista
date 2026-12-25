import { setupWorker } from "msw/browser";
import i18n from "i18next";
import { routerInfoKey } from "@/features/system/useRouterSystemQuery";
import { queryClient } from "@/lib/query-client";
import { loadLocalCapture } from "./scenarios";
import { demoToken, handlers, mockVersion } from "./handlers";

export const worker = setupWorker(...handlers);

let version = mockVersion();

export function syncMockVersion() {
  const next = mockVersion();
  if (next === version) return;
  version = next;
  void queryClient.invalidateQueries({ queryKey: routerInfoKey });
}

export async function startMockWorker(): Promise<string> {
  i18n.addResources("zh-CN", "translation", {
    "auth.fillDemo": "填入演示账号",
    "auth.demoConnection": "离线演示，仅在本机验证",
  });
  i18n.addResources("en-US", "translation", {
    "auth.fillDemo": "Fill demo credentials",
    "auth.demoConnection": "Offline demo · Verified in this browser",
  });
  if (__VISTA_HAS_CAPTURE__) await loadLocalCapture();
  const swUrl = new URL("mockServiceWorker.js", new URL(import.meta.env.BASE_URL, document.baseURI));
  await worker.start({
    quiet: true,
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
  return demoToken();
}
