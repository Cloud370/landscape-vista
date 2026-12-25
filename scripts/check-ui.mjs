/* global document, window, NodeFilter */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const DIST_DEMO_DIR = path.resolve(process.cwd(), "dist/demo");
const ROUTES_FILE = path.resolve(process.cwd(), "src/router/routes.ts");

const VIEWPORTS = [
  { name: "mobile-390", width: 390, height: 844 },
  { name: "laptop-1366", width: 1366, height: 650 },
  { name: "desktop-1920", width: 1920, height: 920 },
];

const LOCALES = ["zh-CN", "en-US"];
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

function discoverReachableRoutes() {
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

async function launchBrowser() {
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

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url ?? "/").split("?")[0];
      const rel = decodeURIComponent(rawUrl).replace(/^\/+/, "");
      let filePath = path.join(rootDir, rel || "index.html");
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403).end();
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, "index.html");
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function inspectPageInvariants(page, viewport) {
  return await page.evaluate((vpWidth) => {
    const issues = [];

    // 1. Zero horizontal page overflow
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 1) {
      issues.push(
        `Horizontal page overflow: scrollWidth=${doc.scrollWidth} > clientWidth=${doc.clientWidth}`,
      );
    }

    // 2. Single-line buttons and sub-nav items must not wrap or overflow their box
    const singleLineSelectors = ['[data-slot="button"]', '[data-slot="section-subnav"] a'];
    for (const sel of singleLineSelectors) {
      for (const el of document.querySelectorAll(sel)) {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;

        if (el.scrollHeight > el.clientHeight + 2) {
          issues.push(
            `Vertical overflow in ${sel} ("${el.textContent?.trim() ?? ""}"): scrollHeight=${el.scrollHeight} > clientHeight=${el.clientHeight}`,
          );
        }
        if (el.scrollWidth > el.clientWidth + 2) {
          issues.push(
            `Horizontal overflow in ${sel} ("${el.textContent?.trim() ?? ""}"): scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth}`,
          );
        }

        // Check line rects for visible text nodes to catch multi-line wrapping inside fixed-height controls
        const range = document.createRange();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let textNode = walker.nextNode();
        while (textNode) {
          if (textNode.textContent && textNode.textContent.trim().length > 0) {
            const parentEl = textNode.parentElement;
            const parentStyle = parentEl ? window.getComputedStyle(parentEl) : null;
            if (
              parentStyle &&
              parentStyle.display !== "none" &&
              parentStyle.visibility !== "hidden" &&
              !parentEl.classList.contains("sr-only")
            ) {
              range.selectNodeContents(textNode);
              const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
              const distinctLines = new Set(rects.map((r) => Math.round(r.top / 4)));
              if (distinctLines.size > 1) {
                issues.push(
                  `Wrapped text inside ${sel} ("${el.textContent?.trim() ?? ""}"): ${distinctLines.size} lines`,
                );
                break;
              }
            }
          }
          textNode = walker.nextNode();
        }
      }
    }

    // 3. Active sub-nav item must be fully visible inside the sub-nav and viewport
    const subNav = document.querySelector('[data-slot="section-subnav"]');
    if (subNav) {
      const navRect = subNav.getBoundingClientRect();
      const active = subNav.querySelector('[aria-current="page"]');
      if (!active) {
        issues.push('Section sub-nav is missing an active [aria-current="page"] link');
      } else {
        const activeRect = active.getBoundingClientRect();
        if (
          activeRect.left < navRect.left - 1 ||
          activeRect.right > navRect.right + 1 ||
          activeRect.left < -1 ||
          activeRect.right > vpWidth + 1
        ) {
          issues.push(
            `Active sub-nav item ("${active.textContent?.trim() ?? ""}") is clipped: item=[${Math.round(activeRect.left)},${Math.round(activeRect.right)}], nav=[${Math.round(navRect.left)},${Math.round(navRect.right)}]`,
          );
        }
      }
    }

    // 4. Raw backend capability identifiers must not appear in nav or badges
    const rawCapRegex = /\b(?:mem_track|metric_persistent|gateway)\b/;
    for (const el of document.querySelectorAll('nav, [data-slot="badge"], [data-slot="section-subnav"]')) {
      const text = el.textContent?.trim() ?? "";
      const hit = rawCapRegex.exec(text);
      if (hit) {
        issues.push(`Raw backend capability token "${hit[0]}" rendered in ${el.tagName.toLowerCase()} ("${text.slice(0, 80)}")`);
      }
    }

    // 5. No exact duplicate description between card body and card footer
    for (const card of document.querySelectorAll('[data-slot="card"]')) {
      const footer = card.querySelector('[data-slot="card-footer"]');
      if (!footer) continue;
      const footerTexts = [...footer.querySelectorAll("span, p")]
        .map((n) => n.textContent?.trim() ?? "")
        .filter((s) => s.length >= 8);
      if (footerTexts.length === 0) continue;
      const bodyTexts = new Set(
        [...card.querySelectorAll("p")]
          .filter((p) => !footer.contains(p))
          .map((p) => p.textContent?.trim() ?? "")
          .filter((s) => s.length >= 8),
      );
      for (const ft of footerTexts) {
        if (bodyTexts.has(ft)) {
          issues.push(`Duplicate card body/footer copy detected: "${ft}"`);
        }
      }
    }

    // 6. On mobile (< 768px), bottom fixed tab bar must not obscure bottom-most interactive control after scrolling to bottom
    if (vpWidth < 768) {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const bottomNav = document.querySelector("nav.fixed");
      if (bottomNav) {
        const navTop = bottomNav.getBoundingClientRect().top;
        const main = document.querySelector("main");
        if (main) {
          let maxBottom = 0;
          let worstLabel = "";
          for (const ctrl of main.querySelectorAll("button, a[href], input, textarea")) {
            const style = window.getComputedStyle(ctrl);
            if (style.display === "none" || style.visibility === "hidden") continue;
            const rect = ctrl.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.bottom > maxBottom) {
              maxBottom = rect.bottom;
              worstLabel = ctrl.textContent?.trim() || ctrl.getAttribute("aria-label") || ctrl.tagName;
            }
          }
          if (maxBottom > navTop + 1) {
            issues.push(
              `Mobile bottom bar obscures interactive control ("${worstLabel}"): controlBottom=${Math.round(maxBottom)} > navTop=${Math.round(navTop)}`,
            );
          }
        }
      }
      window.scrollTo(0, 0);
    }

    return issues;
  }, viewport.width);
}

async function capturePage(page, viewport, locale, name) {
  if (!screenshotDir || locale !== "zh-CN" || (viewport.width !== 1920 && !(viewport.width === 390 && name === "system-backup"))) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.mouse.move(0, 0);
  await page.evaluate(async () => { window.scrollTo(0, 0); await document.fonts.ready; });
  await page.screenshot({ path: path.join(screenshotDir, `${viewport.width}-${name}.png`), animations: "disabled", scale: "css" });
}

async function checkMaintenancePage(page, route, viewport, locale) {
  if (route === "/system/security") {
    await page.locator('[data-slot="current-session"]').filter({ hasText: "root" }).waitFor();
    const form = page.locator('[data-slot="password-change"] form');
    assert.equal(await form.locator('input[type="password"]').count(), 3);
    assert.equal(await form.locator('[data-slot="password-toggle"]').count(), 3);
    await capturePage(page, viewport, locale, "system-security");
  } else if (route === "/system/backup") {
    await page.locator('[data-action="export-config"]').waitFor();
    assert.equal(await page.locator('[data-slot="config-restore"] input[type="file"]').getAttribute("accept"), ".toml");
    assert.equal(await page.locator('[data-action="stage-config"]').isDisabled(), true);
  } else if (route === "/insights/memory") {
    await page.locator('[data-slot="memory-snapshot"] time[datetime]').waitFor();
    const bars = page.locator('[data-slot="memory-modules"] li [aria-hidden="true"] > span[style]');
    const shares = await bars.evaluateAll((items) => items.map((item) => parseFloat(item.style.width)));
    assert.ok(shares.length > 1 && shares[0] > 0);
    assert.deepEqual(shares, [...shares].sort((a, b) => b - a));
    assert.doesNotMatch(await page.locator("main").innerText(), /mem_track|metric_persistent|memory\.modules\./);
    await capturePage(page, viewport, locale, "insights-memory");
  }
}

async function checkBackupFlow(page, baseUrl, viewport, locale, copy) {
  await page.goto(`${baseUrl}/#/system/backup`);
  const restore = page.locator('[data-slot="config-restore"]');
  const write = restore.locator('[data-action="stage-config"]');
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.locator('[data-action="export-config"]').click(),
  ]);
  const name = download.suggestedFilename();
  assert.equal(name, "landscape_init_v0.29.2.toml");
  const buffer = fs.readFileSync(await download.path());
  assert.match(buffer.toString(), /vista_demo_backup = true/);
  await page.locator('[data-slot="last-export"]').filter({ hasText: name }).waitFor();
  const calls = [];
  const observe = (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/system/config/import") calls.push(url.searchParams.get("upload_only"));
  };
  page.on("request", observe);
  const select = async (name, buffer, stage) => {
    await restore.locator("input").setInputFiles({ name, buffer, mimeType: "application/toml" });
    await page.locator(`[data-slot="config-restore"][data-stage="${stage}"]`).waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  };
  await select(name, buffer, "validated");
  assert.ok((await restore.innerText()).includes(name));
  await capturePage(page, viewport, locale, "system-backup");
  const dialog = page.locator('[data-slot="dialog"]');
  await write.click();
  await dialog.filter({ hasText: copy.backup.confirmDescription }).waitFor();
  assert.ok((await dialog.innerText()).includes(name));
  await dialog.getByRole("button", { name: copy.forms.cancel }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(calls, ["true"]);

  // A different selection invalidates the previous approval, even when validation fails.
  await select("old.toml", Buffer.from('version = "0.28.0"'), "failed");
  assert.equal(await restore.getByRole("alert").innerText(), copy.backup.mismatch);
  assert.equal(await write.isDisabled(), true);
  await select("a".repeat(120) + ".toml", buffer, "validated");
  await write.click();
  await dialog.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await dialog.getByRole("button", { name: copy.backup.confirm }).click();
  await page.locator('[data-slot="config-restore"][data-stage="staged"]').waitFor();
  assert.deepEqual(calls, ["true", "true", "true", "false"]);
  page.off("request", observe);
}

async function checkPasswordFlow(page, baseUrl, copy) {
  const form = page.locator('[data-slot="password-change"] form');
  const endpoint = `${baseUrl}/api/v1/system/config/edit/auth`;
  let writes = 0;
  const observe = (request) => { if (request.url() === endpoint) writes++; };
  page.on("request", observe);
  await page.goto(`${baseUrl}/#/system/security`);
  await page.locator('[data-action="sign-out"]').click();
  await page.locator('[data-slot="dialog"]').waitFor();
  await page.keyboard.press("Escape");
  const submit = async (next, confirm) => {
    await form.locator("#current_password").fill("root");
    await form.locator("#new_password").fill(next);
    await form.locator("#confirm_password").fill(confirm);
    await form.locator('[data-slot="password-toggle"]').first().click();
    await form.locator('button[type="submit"]').click();
    assert.deepEqual(await form.locator("input").evaluateAll((fields) =>
      fields.map((field) => !field.value && field.type === "password")), [true, true, true]);
  };
  const sample = "VistaFixture7";
  await submit("short", "short");
  await form.getByRole("alert").filter({ hasText: copy.security.weak }).waitFor();
  await submit(sample, "different");
  await form.getByRole("alert").filter({ hasText: copy.security.mismatch }).waitFor();
  assert.equal(writes, 0);
  await page.goto(`${baseUrl}/#/system/security?mockPassword=managed`);
  await submit(sample, sample);
  await form.getByRole("alert").filter({ hasText: copy.security.managed }).waitFor();
  await page.goto(`${baseUrl}/#/system/security`);
  await submit(sample, sample);
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();
  assert.equal(writes, 2);
  page.off("request", observe);
}

async function checkMemoryFlow(page, baseUrl, copy) {
  await page.goto(`${baseUrl}/#/insights/memory`);
  const snapshot = page.locator('[data-slot="memory-snapshot"]');
  const idleSnapshot = page.locator('[data-slot="memory-snapshot"][aria-busy="false"]');
  await idleSnapshot.waitFor();
  const previous = await snapshot.locator("time").getAttribute("datetime");
  const refreshResponse = page.waitForResponse(
    (res) => res.url().endsWith("/self-monitor/memory/modules") && res.status() === 200,
  );
  await snapshot.locator('[data-action="refresh-memory"]').click();
  await refreshResponse;
  await snapshot.locator(`time:not([datetime="${previous}"])`).waitFor();
  await idleSnapshot.waitFor();
  let probes = 0;
  const observe = (request) => { if (request.url().endsWith("/self-monitor/memory/modules")) probes++; };
  page.on("request", observe);
  for (const mode of ["absent", "missing"]) {
    await page.goto(`${baseUrl}/?mockMemory=${mode}#/insights/memory`);
    await snapshot.getByRole("status").filter({ hasText: copy.memory.unavailable }).waitFor();
    assert.equal(await page.locator('[data-slot="memory-modules"]').count(), 0);
    assert.equal(probes, mode === "absent" ? 0 : 1);
    assert.doesNotMatch(await snapshot.innerText(), /mem_track/);
  }
  page.off("request", observe);
}

async function checkLoginFlow(page, baseUrl, viewportWidth, checkThrottle) {
  const isMobile = viewportWidth < 768;
  const target = "/network/flows?filter=work%20devices&tab=2";
  await page.goto(`${baseUrl}/#${target}`);

  async function openSignOutDialog() {
    if (isMobile) {
      await page.locator('button[popovertarget="vista-appearance"]:visible').first().click();
      await page.locator('#vista-appearance [data-slot="account"]').click();
    } else {
      await page.locator('aside [data-slot="account"]').click();
    }
  }

  await openSignOutDialog();
  const dialog = page.locator('[data-slot="dialog"]');
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await openSignOutDialog();
  await dialog.getByRole("button").last().click();
  await page.locator('[data-slot="form-notice"]').waitFor();
  await page.reload();
  await page.goto(`${baseUrl}/#${target}`);
  await page.locator('input[autocomplete="username"]').waitFor();
  assert.equal(new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("returnTo"), target);

  const password = page.locator('input[autocomplete="current-password"]');
  const toggle = page.locator('[data-slot="password-toggle"]');
  await toggle.click();
  assert.equal(await password.getAttribute("type"), "text");
  await toggle.click();
  assert.equal(await password.getAttribute("type"), "password");

  async function submit(status) {
    const [response] = await Promise.all([
      page.waitForResponse((response) => response.url() === `${baseUrl}/api/auth/login`),
      password.press("Enter"),
    ]);
    assert.equal(response.fromServiceWorker(), true);
    assert.equal(response.status(), status);
    assert.equal(await response.request().headerValue("authorization"), null);
  }

  const fill = page.locator('[data-slot="demo-fill"]');
  await fill.click();
  await password.fill("incorrect");
  await submit(401);
  await page.getByRole("alert").waitFor();
  await fill.click();
  await submit(200);
  await page.locator(isMobile ? 'button[popovertarget="vista-appearance"]:visible' : 'aside [data-slot="account"]').first().waitFor();
  await page.locator('[data-slot="toast"]').waitFor();
  assert.equal(new URL(page.url()).hash, `#${target}`);

  if (checkThrottle) {
    // Direct login previews stay interactive even with an active demo session.
    // Matches Landscape's rate limiter: failures 1-5 return 401 and arm lockout; 6th returns 429.
    await page.goto(`${baseUrl}/#/login`);
    await fill.click();
    await password.fill("incorrect");
    for (const status of [401, 401, 401, 401, 401, 429]) {
      await submit(status);
      await page.getByRole("alert").waitFor();
    }
    await page.goto(`${baseUrl}/#/`);
    await page.locator(isMobile ? 'button[popovertarget="vista-appearance"]:visible' : 'aside [data-slot="account"]').first().waitFor();
  }
}

async function checkCompatibility(page, baseUrl, viewport) {
  const banner = page.locator('[data-slot="compatibility-banner"]');
  const dialog = page.locator('[data-slot="dialog"]');
  const about = page.locator('[data-slot="router-info"]');
  const mobile = viewport.width < 768;
  const pill = page.locator(`${mobile ? "#vista-appearance" : "aside"} [data-slot="version-pill"]`);
  const dismiss = '[data-action="dismiss-version"]';
  const details = '[data-action="version-details"]';

  // Wait for the actual version, so an unfinished probe cannot pass a silence check.
  await page.goto(`${baseUrl}/#/system/about`);
  await about.locator('[data-slot="router-version"]').filter({ hasText: "v0.29.2" }).waitFor();
  assert.equal(await about.getAttribute("data-status"), "supported");
  assert.equal(await banner.count(), 0);
  assert.equal(await pill.count(), 0);
  assert.equal(await page.locator('a[href="/api/docs"]').count(), 1);

  await page.goto(`${baseUrl}/#/?routerVersion=0.26.3`);
  await banner.filter({ hasText: "v0.26.3" }).waitFor();
  assert.equal(await banner.getAttribute("data-status"), "outdated");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await banner.locator(details).click();
  await dialog.waitFor();
  const text = await dialog.innerText();
  for (const value of ["v0.26.3", "vista-edge", "v0.29.0"]) assert.ok(text.includes(value), value);
  assert.equal(await dialog.locator('a[target="_blank"][rel~="noopener"][rel~="noreferrer"]').count(), 2);
  await dialog.locator(dismiss).click();
  await banner.waitFor({ state: "hidden" });
  await page.reload();
  if (mobile) await page.locator('button[popovertarget="vista-appearance"]:visible').first().click();
  await pill.filter({ hasText: "v0.26.3" }).waitFor();
  assert.equal(await banner.count(), 0);
  await pill.click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /v0\.26\.3/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  await page.goto(`${baseUrl}/#/?routerVersion=0.27.0`);
  await banner.filter({ hasText: "v0.27.0" }).waitFor();
  await banner.locator(dismiss).click();
  await banner.waitFor({ state: "hidden" });
  await page.goto(`${baseUrl}/#/?routerVersion=0.30.0`);
  await banner.filter({ hasText: "v0.30.0" }).waitFor();
  assert.equal(await banner.getAttribute("data-status"), "newer");
  await banner.locator(details).click();
  await dialog.waitFor();
  const newerLinks = await dialog
    .locator('a[target="_blank"][rel~="noopener"][rel~="noreferrer"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
  assert.equal(newerLinks.length, 2);
  assert.ok(newerLinks.some((href) => href.includes("landscape-vista")));
  assert.ok(newerLinks.some((href) => href.includes("/releases")));
  assert.ok(!newerLinks.some((href) => href.includes("manual-deployment")));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  await page.goto(`${baseUrl}/?routerVersion=0.28.9#/system/about`);
  await about.locator(details).click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /v0\.28\.9/);
  await page.keyboard.press("Escape");
  await page.goto(`${baseUrl}/#/system/about?routerVersion=dev`);
  await about.locator('[data-slot="router-version"]').filter({ hasText: "dev" }).waitFor();
  assert.equal(await about.getAttribute("data-status"), "unknown");
  assert.equal(await banner.count(), 0);
  assert.equal(await pill.count(), 0);
}

async function main() {
  if (!fs.existsSync(DIST_DEMO_DIR)) {
    console.error("dist/demo/ does not exist. Run `pnpm build:demo` before `pnpm check:ui`.");
    process.exit(1);
  }

  const routes = discoverReachableRoutes();
  assert.ok(routes.includes("/login"), "Missing /login in the route registry");
  const { server, baseUrl } = await startStaticServer(DIST_DEMO_DIR);
  const browser = await launchBrowser();
  const failures = [];
  const failDir = path.join(os.tmpdir(), "vista-check-ui-failures");

  try {
    for (const locale of LOCALES) {
      const copy = JSON.parse(fs.readFileSync(path.resolve("src/i18n/locales", locale + ".json"), "utf8"));
      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        });
        await context.addInitScript((lng) => {
          window.localStorage.setItem("landscape_vista_locale", lng);
          window.localStorage.setItem("landscape_vista_mock_scenario", "power");
        }, locale);

        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));
        try {
          for (const route of routes) {
            pageErrors.length = 0;
            const url = `${baseUrl}/#${route}`;
            await page.goto(url, { waitUntil: "networkidle" });
            await page.waitForSelector("main", { state: "visible" });
            if (route === "/") {
              await page.waitForSelector('[data-guide="cores"]', { state: "visible", timeout: 5000 });
            } else if (route === "/login") {
              await page.waitForSelector('form input[autocomplete="current-password"]', { timeout: 5000 });
            }
            await page.waitForTimeout(120);
            await checkMaintenancePage(page, route, viewport, locale);

            const issues = await inspectPageInvariants(page, viewport);
            if (pageErrors.length > 0) {
              issues.push(...pageErrors.map((msg) => `Uncaught page error: ${msg}`));
            }
            const mainText = await page.locator("main").innerText();
            if (!mainText.trim()) {
              issues.push("Main content rendered empty.");
            }
            if (issues.length > 0) {
              fs.mkdirSync(failDir, { recursive: true });
              const slug = route === "/" ? "overview" : route.slice(1).replace(/\//g, "-");
              const shotPath = path.join(failDir, `${viewport.name}_${locale}_${slug}.png`);
              await page.screenshot({ path: shotPath, fullPage: true });
              failures.push({ route, locale, viewport: viewport.name, issues, shotPath });
            }
          }
          pageErrors.length = 0;
          await checkBackupFlow(page, baseUrl, viewport, locale, copy);
          await checkPasswordFlow(page, baseUrl, copy);
          await checkMemoryFlow(page, baseUrl, copy);
          await checkCompatibility(page, baseUrl, viewport);
          await checkLoginFlow(page, baseUrl, viewport.width, viewport.width === 390 && locale === "zh-CN");
          assert.deepEqual(pageErrors, []);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  if (failures.length > 0) {
    console.error(`UI check failed (${failures.length} route/surface violations):`);
    for (const f of failures) {
      console.error(`  - [${f.viewport} · ${f.locale}] ${f.route} (screenshot: ${f.shotPath})`);
      for (const issue of f.issues) {
        console.error(`      * ${issue}`);
      }
    }
    process.exit(1);
  }

  console.log(
    `UI check passed (${routes.length} routes x ${VIEWPORTS.length} viewports x ${LOCALES.length} locales = ${routes.length * VIEWPORTS.length * LOCALES.length} checks, plus backup, password, memory, compatibility, sign-in and sign-out flows).`,
  );
}

main().catch((err) => {
  console.error("UI check crashed:", err);
  process.exit(1);
});
