import { setupWorker } from "msw/browser";
import i18n from "i18next";
import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import { loadLocalCapture } from "./scenarios";
import { demoToken, handlers, mockVersion } from "./handlers";

export const worker = setupWorker(...handlers);

let version = mockVersion();

export function syncMockVersion() {
  const next = mockVersion();
  if (next === version) return;
  version = next;
  void queryClient.invalidateQueries({ queryKey: queryKeys.system.info });
}

export async function startMockWorker(): Promise<string> {
  i18n.addResources("zh-CN", "translation", {
    "auth.fillDemo": "填入演示账号",
    "auth.demoConnection": "离线演示，仅在本机验证",
    "security.demoUpdated": "改密演示完成，演示账号的密码未变。",
    "backup.demoHint": "离线演示请使用本页导出的示例文件，勿上传真实备份。",
    "backup.demoStaged": "恢复演示完成，未写入任何路由器。",
    "common.demoErrorDesc": "离线演示数据加载失败，请重试或在顶部切换演示场景。",
  });
  i18n.addResources("en-US", "translation", {
    "auth.fillDemo": "Fill demo credentials",
    "auth.demoConnection": "Offline demo · Verified in this browser",
    "security.demoUpdated": "Password change simulated. The demo password is unchanged.",
    "backup.demoHint": "Use the sample file from this page. Keep real backups out of the demo.",
    "backup.demoStaged": "Restore simulated. No router was changed.",
    "common.demoErrorDesc": "Couldn’t load the demo snapshot. Try again or switch demo scenarios.",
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
