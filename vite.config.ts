import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

// Match resolved packages, including pnpm paths, without forcing optional mock modules into production.
function vendorChunk(id: string) {
  if (id.includes("/src/i18n/locales/zh-CN/")) return "locale-zh";
  if (id.includes("/src/i18n/locales/en-US/")) return "locale-en";
  if (!id.includes("/node_modules/")) return;
  const pkg = id.slice(id.lastIndexOf("/node_modules/") + "/node_modules/".length);
  if (/^(react|react-dom|scheduler|react-router)\//.test(pkg)) return "react";
  if (/^(recharts|victory-vendor|d3-[^/]+|@reduxjs|react-redux|redux|reselect|immer)\//.test(pkg)) return "charts";
  if (/^(@tanstack|i18next|react-i18next)\//.test(pkg)) return "query-i18n";
  if (/^(@landscape-router|zod)\//.test(pkg)) return "schemas";
}

export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const isMockMode = mode === "mock" || mode === "demo";
  const isDemoBuild = mode === "demo";
  const proxyAddress = env.VITE_PROXY_ADDRESS || "localhost";
  const proxyPort = env.VITE_PROXY_PORT || "6443";
  const devHost = env.VITE_DEV_HOST || "127.0.0.1";
  const captureFile = command === "serve" && !isPreview && mode === "mock" ? env.VISTA_CAPTURE_FILE : undefined;
  const routerTarget = `https://${proxyAddress}:${proxyPort}`;

  return {
    base: isDemoBuild ? "./" : "/",
    publicDir: isMockMode ? "src/mocks/public" : "public",
    define: {
      __VISTA_MOCK__: JSON.stringify(isMockMode),
      __VISTA_HAS_CAPTURE__: JSON.stringify(Boolean(captureFile)),
    },
    plugins: [
      react(),
      tailwindcss(),
      !!captureFile && {
        name: "vista-local-capture",
        apply: "serve",
        configureServer(server) {
          // A developer may start Vite with --host. Never serve a private replay on the LAN.
          server.middlewares.use("/__vista/capture", (req, res) => {
            const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");
            const host = req.headers.host ?? "";
            const origin = req.headers.origin;
            res.setHeader("Cache-Control", "no-store");
            res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
            if (!local || req.method !== "GET" || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
              || (origin && origin !== `http://${host}` && origin !== `https://${host}`)) {
              res.writeHead(404).end();
              return;
            }
            try {
              const data = JSON.parse(readFileSync(captureFile, "utf8"));
              if (data?.scenarioId !== "sample" || !data.capture) throw new Error();
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify(data));
            } catch {
              res.writeHead(404).end();
            }
          });
        },
      },
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      outDir: isDemoBuild ? "dist/demo" : "dist/web",
      emptyOutDir: true,
      rollupOptions: {
        output: { manualChunks: vendorChunk, onlyExplicitManualChunks: true },
      },
    },
    server: {
      host: devHost,
      port: 5173,
      proxy: isMockMode
        ? undefined
        : {
            "/api": {
              target: routerTarget,
              changeOrigin: true,
              secure: false,
              ws: true,
            },
            "/scalar": {
              target: routerTarget,
              changeOrigin: true,
              secure: false,
            },
          },
    },
  };
});
