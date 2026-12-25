import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./index.css";
import "./i18n";
import { initApiClient } from "./lib/api/client";
import { initializeSession } from "./lib/api/session";
import { initializeAppearance } from "./lib/theme";
import { App, router } from "./App";

async function bootstrap() {
  initializeAppearance();
  initApiClient();

  if (__VISTA_MOCK__) {
    const { startMockWorker, syncMockVersion } = await import("./mocks/browser");
    initializeSession(await startMockWorker());
    router.subscribe(syncMockVersion);
  } else {
    initializeSession();
  }

  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root mount element #root not found");
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();
