/* global document, window */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

export const DIST_DEMO_DIR = path.resolve(process.cwd(), "dist/demo");
const ROUTES_FILE = path.resolve(process.cwd(), "src/router/routes.ts");

export const VIEWPORTS = [
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-1024", width: 1024, height: 768 },
  { name: "laptop-1366", width: 1366, height: 650 },
  { name: "desktop-1920", width: 1920, height: 920 },
  { name: "desktop-2560", width: 2560, height: 1440 },
];

export const LOCALES = ["zh-CN", "en-US"];
const screenshotDir = process.env.VISTA_UI_SCREENSHOTS;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export function discoverReachableRoutes() {
  const source = fs.readFileSync(ROUTES_FILE, "utf8");
  const allPaths = [...source.matchAll(/path:\s*["'](\/[^"']*)["']/g)].map((m) => m[1]);
  const unique = [...new Set(allPaths)];
  // Keep leaf routes (exclude parent redirect prefixes that have sub-routes).
  const leafRoutes = unique.filter(
    (p) => p === "/" || !unique.some((other) => other !== p && other.startsWith(`${p}/`)),
  );
  if (leafRoutes.length === 0) {
    throw new Error(`No reachable routes discovered from ${ROUTES_FILE}.`);
  }
  return leafRoutes;
}

function findCachedChromiumExecutables() {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), ".cache", "ms-playwright"),
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "ms-playwright") : undefined,
  ].filter(Boolean);

  const subPaths = [
    "chrome-linux64/chrome",
    "chrome-linux/chrome",
    "chrome-linux-arm64/chrome",
    "chrome-headless-shell-linux64/chrome-headless-shell",
    "chrome-headless-shell-linux-arm64/chrome-headless-shell",
    "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
    "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-headless-shell-mac-arm64/chrome-headless-shell",
    "chrome-headless-shell-mac-x64/chrome-headless-shell",
    "chrome-win/chrome.exe",
    "chrome-win64/chrome.exe",
    "chrome-headless-shell-win64/chrome-headless-shell.exe",
  ];

  const found = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^chromium(?:_headless_shell)?-/.test(entry.name))
      .map((entry) => entry.name)
      .sort()
      .reverse();

    for (const dir of dirs) {
      for (const sub of subPaths) {
        const candidate = path.join(root, dir, sub);
        if (fs.existsSync(candidate)) found.push(candidate);
      }
    }
  }
  return found;
}

function findSystemChromiumExecutables() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ].filter(Boolean);
  return candidates.filter((p) => fs.existsSync(p));
}

export async function launchBrowser() {
  // 1. Explicit env path first
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit && fs.existsSync(explicit)) {
    return await chromium.launch({ headless: true, executablePath: explicit });
  }

  // 2. Playwright bundled Chromium (default in CI)
  try {
    return await chromium.launch({ headless: true });
  } catch {
    // Fall through to cached & system browsers so contributors don't need an extra 300MB download.
  }

  // 3. Any cached Playwright Chromium revision across Linux/macOS/Windows
  for (const executablePath of findCachedChromiumExecutables()) {
    try {
      return await chromium.launch({ headless: true, executablePath });
    } catch {
      // Try next candidate
    }
  }

  // 4. Installed system browsers via Playwright channels (macOS / Windows / Linux)
  for (const channel of ["chrome", "msedge", "chromium"]) {
    try {
      return await chromium.launch({ headless: true, channel });
    } catch {
      // Try next channel
    }
  }

  // 5. Common system executable paths
  for (const executablePath of findSystemChromiumExecutables()) {
    try {
      return await chromium.launch({ headless: true, executablePath });
    } catch {
      // Try next path
    }
  }

  throw new Error(
    "No Chromium-based browser found. Install Google Chrome / Microsoft Edge, set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, or run `pnpm exec playwright install chromium`.",
  );
}

export function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    // All contexts use the same immutable build for the duration of the run.
    const files = new Map();
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url ?? "/").split("?")[0];
      const rel = decodeURIComponent(rawUrl).replace(/^\/+/, "");
      let filePath = path.join(rootDir, rel || "index.html");
      if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
        res.writeHead(403).end();
        return;
      }
      if (!files.has(filePath) && !fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) {
        filePath = path.join(rootDir, "index.html");
      }
      const ext = path.extname(filePath);
      if (!files.has(filePath)) files.set(filePath, fs.readFileSync(filePath));
      res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
      if (rel.startsWith("assets/")) res.setHeader("Cache-Control", "max-age=3600, immutable");
      res.end(files.get(filePath));
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

export async function capturePage(page, viewport, locale, name) {
  if (!screenshotDir || locale !== "zh-CN") return;
  const sidebar = name.startsWith("sidebar-");
  const shouldCapture = sidebar
    ? viewport.width === 1024
    : viewport.width === 1920 || (viewport.width === 390 && name === "system-backup");
  if (!shouldCapture) return;

  fs.mkdirSync(screenshotDir, { recursive: true });
  if (!sidebar) {
    await page.mouse.move(0, 0);
    await page.evaluate(async () => {
      window.scrollTo(0, 0);
      await document.fonts.ready;
    });
  }
  await page.screenshot({
    path: path.join(screenshotDir, `${viewport.width}-${name}.png`),
    animations: "disabled",
    scale: sidebar ? "device" : "css",
  });
}

export function loadLocaleCopy(locale) {
  const isRec = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  const mergeInto = (target, source) => {
    for (const [k, v] of Object.entries(source)) {
      if (isRec(target[k]) && isRec(v)) mergeInto(target[k], v);
      else target[k] = v;
    }
  };
  const dir = path.resolve("src/i18n/locales", locale);
  const merged = {};
  for (const file of fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    mergeInto(merged, JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));
  }
  return merged;
}
