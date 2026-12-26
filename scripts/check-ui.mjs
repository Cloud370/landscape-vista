/* global document, window, NodeFilter */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { checkSharedControls } from "./check-shared-controls.mjs";

const DIST_DEMO_DIR = path.resolve(process.cwd(), "dist/demo");
const ROUTES_FILE = path.resolve(process.cwd(), "src/router/routes.ts");

const VIEWPORTS = [
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-1024", width: 1024, height: 768 },
  { name: "laptop-1366", width: 1366, height: 650 },
  { name: "desktop-1920", width: 1920, height: 920 },
  { name: "desktop-2560", width: 2560, height: 1440 },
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
  if (route === "/services/gateway") {
    await page.locator('[data-slot="proxy-status"]').waitFor();
    const rows = page.locator('[data-slot="proxy-rule-row"]');
    assert.equal(await rows.count(), 12);
    if (viewport.width >= 1024) {
      assert.equal((await rows.first().boundingBox()).height, 52);
      assert.equal((await page.locator('[data-slot="proxy-status"]').boundingBox()).height, 52);
    }
  } else if (route === "/system/general") {
    await page.locator('[data-slot="config-time"] [data-slot="time-sync-status"]').waitFor();
    await page.locator('[data-slot="config-lan-hostname"] #lan-hostname-suffix').waitFor();
    await page.locator('[data-slot="config-dns-cache"] #dns-cache-capacity').waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /\b(?:mem_track|metric_persistent|gateway)\b/);
  } else if (route === "/system/appearance") {
    await page.locator('[data-slot="appearance-preview"]').waitFor();
    await page.locator('[data-slot="appearance-presets"] [data-palette="vista"]').waitFor();
  } else if (route === "/system/security") {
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

async function checkGatewayFlow(page, baseUrl, viewport, locale, copy) {
  const strings = copy.servicesGateway;
  const url = `${baseUrl}/#/services/gateway`;
  await page.goto(url);
  const status = page.locator('[data-slot="proxy-status"]');
  await status.waitFor();
  assert.equal(await status.getByRole("button", { name: strings.lastError }).count(), 0);
  const rows = page.locator('[data-slot="proxy-rule-row"]');
  const nas = rows.filter({ hasText: "nas.example.net" });
  const legacy = rows.filter({ hasText: strings.mode.legacy_path_prefix });
  const paths = page.locator('[data-slot="proxy-path-row"]');
  const expand = nas.getByRole("button", { name: strings.showPaths.replace("{{name}}", "NAS").replace("{{count}}", "3") });
  assert.equal(await legacy.getByRole("switch").isDisabled(), true);
  assert.match(await rows.filter({ hasText: "media.example.org" }).innerText(), new RegExp(strings.cert.missing));
  assert.doesNotMatch(await page.locator("main").innerText(), /demo-nas-api|X-Demo-Service|\bgateway\b/);

  const search = status.getByRole("searchbox", { name: strings.search });
  await page.keyboard.press("/");
  assert.equal(await search.evaluate((input) => input === document.activeElement), true);
  await search.fill("/api");
  assert.equal(await rows.count(), 1);
  await search.fill("");
  await expand.click();
  await paths.first().waitFor();
  assert.deepEqual(await paths.locator("span.font-mono").evaluateAll((elements) =>
    elements.filter((el) => el.textContent.startsWith("/")).map((el) => el.textContent)), ["/api", "/ws", "/static"]);
  assert.equal((await paths.first().boundingBox()).height, 40);

  async function capture(name) {
    if (!screenshotDir) return;
    fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, `proxy-${locale}-${viewport.width}-${name}.png`), animations: "disabled" });
  }
  await capture("ledger");
  const guide = page.locator('[data-guide="gatewayReverseProxy"]:visible').first();
  await guide.click();
  const guideDialog = page.getByRole("dialog", { name: copy.guide.gatewayReverseProxy.title, exact: true });
  await guideDialog.waitFor();
  await capture("guide");
  await page.mouse.click(2, 2);
  await guideDialog.waitFor({ state: "hidden" });

  await nas.getByRole("button", { name: /nas\.example\.net/ }).click();
  const drawer = page.locator('[data-slot="drawer"]');
  await drawer.waitFor();
  assert.equal((await drawer.boundingBox()).width, viewport.width >= 768 ? 380 : viewport.width);
  assert.equal(await drawer.getByRole("link", { name: strings.cert.openDomains }).getAttribute("href"), "#/services/domains");
  await capture("inspector");
  await drawer.getByRole("button", { name: strings.close, exact: true }).click();

  const menu = nas.getByRole("button", { name: strings.actions.replace("{{name}}", "NAS") });
  const form = page.locator('[data-slot="proxy-rule-form"]');
  const dialog = page.locator('[data-slot="dialog"]');
  const routerReads = [];
  const collect = (request) => {
    if (request.url().includes("/api/v1/gateway/")) routerReads.push(request);
  };
  page.on("request", collect);
  try {
    await menu.click();
    await page.getByRole("menuitem", { name: strings.edit }).click();
    await form.waitFor();
    assert.ok(routerReads.some((request) => request.method() === "GET" && request.url().endsWith("/rules/proxy-nas")));
    assert.equal(await form.getByRole("textbox", { name: strings.editor.name, exact: true }).inputValue(), "NAS");
    await capture("editor");
    if (viewport.width === 1920 && locale === "en-US") {
      const write = page.waitForRequest((request) => request.method() === "PUT" && request.url().endsWith("/rules/proxy-nas"));
      await form.getByRole("textbox", { name: strings.editor.name, exact: true }).fill("NAS changed");
      await dialog.getByRole("button", { name: strings.editor.save }).click();
      const body = (await write).postDataJSON();
      assert.equal(body.update_at, 1);
      assert.deepEqual(body.match_rule.path_groups.map((group) => group.prefix), ["/api", "/ws", "/static"]);
      assert.equal(body.match_rule.path_groups[0].upstream.request_headers[0].value, "demo-nas-api");
      await dialog.waitFor({ state: "hidden" });
      await nas.getByRole("button", { name: strings.actions.replace("{{name}}", "NAS changed") }).click();
      await page.getByRole("menuitem", { name: strings.duplicate }).click();
      await form.waitFor();
      assert.equal(await form.getByRole("textbox", { name: strings.editor.domains, exact: true }).inputValue(), "");
      assert.equal(await form.getByRole("switch", { name: strings.editor.enabled, exact: true }).getAttribute("aria-checked"), "false");
      await form.getByRole("textbox", { name: strings.editor.domains, exact: true }).fill("copy.example.org");
      await dialog.getByRole("button", { name: strings.editor.save }).click();
      await dialog.waitFor({ state: "hidden" });
      const duplicate = rows.filter({ hasText: "copy.example.org" });
      await duplicate.waitFor();
      await duplicate.getByRole("button", { name: /Actions for/ }).click();
      await page.getByRole("menuitem", { name: strings.delete }).click();
      await dialog.getByRole("button", { name: strings.delete }).click();
      await duplicate.waitFor({ state: "hidden" });
    } else {
      await dialog.getByRole("button", { name: strings.close, exact: true }).click();
    }
    assert.equal(await form.count(), 0);
    assert.doesNotMatch(await page.locator("main").innerText(), /demo-nas-api|X-Demo-Service/);

    if (viewport.width === 1920) {
      const scenarios = page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first();
      async function selectScenario(scenario) {
        const button = scenarios.getByRole("button", { name: copy.preview[scenario], exact: true });
        await button.click();
        await button.and(page.locator('[aria-pressed="true"]')).waitFor();
      }
      await selectScenario("home");
      await rows.nth(4).waitFor({ state: "hidden" });
      assert.equal(await rows.count(), 4);
      await selectScenario("incident");
      const lastError = status.getByRole("button", { name: strings.lastError });
      await lastError.click();
      await page.getByText("The HTTPS listener could not bind", { exact: false }).waitFor();
      await status.getByRole("button", { name: strings.restartLabel }).click();
      await dialog.getByRole("button", { name: strings.restart, exact: true }).click();
      await lastError.waitFor({ state: "hidden" });
      routerReads.length = 0;
      await selectScenario("onboarding");
      await page.locator('[data-slot="proxy-unavailable"]').getByText(strings.unavailable).waitFor();
      assert.equal(routerReads.length, 0);
      await selectScenario("power");
      await rows.nth(11).waitFor();
    }
    const dismissToast = page.locator('[data-slot="toast"]').getByRole("button", { name: copy.forms.dismiss });
    if (await dismissToast.isVisible()) await dismissToast.click();
  } finally {
    page.off("request", collect);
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

async function checkSystemPagesFlow(page, baseUrl, viewport, copy) {
  // --- 1. /system/general: sync now, dirty/reset isolation, validation, save, 409 conflict & reload, capability gating ---
  await page.goto(`${baseUrl}/#/system/general`);
  const timeCard = page.locator('[data-slot="config-time"]');
  const lanCard = page.locator('[data-slot="config-lan-hostname"]');
  const dnsCacheCard = page.locator('[data-slot="config-dns-cache"]');
  await timeCard.locator('[data-slot="time-sync-status"]').waitFor();
  await lanCard.locator("#lan-hostname-suffix").waitFor();
  await dnsCacheCard.locator("#dns-cache-ttl").waitFor();
  await page.locator('[data-slot="config-self-monitor"]').waitFor();
  await page.locator('[data-slot="config-gateway"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Trigger Sync Now & verify bounded polling refreshes status cleanly
  const [syncResponse] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/v1/system/time/sync_now") && res.status() === 200),
    timeCard.locator('[data-action="sync-time-now"]').click(),
  ]);
  assert.equal(syncResponse.status(), 200);
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();

  // NTP servers textarea keeps newlines while typing instead of collapsing lines
  const serversBox = timeCard.locator("#time-servers");
  const initialServers = await serversBox.inputValue();
  await serversBox.focus();
  await serversBox.press("End");
  await serversBox.press("Enter");
  await serversBox.type("ntp2.example.org");
  assert.ok((await serversBox.inputValue()).includes("\nntp2.example.org\n"));
  await timeCard.locator('[data-action="reset-section"]').click();
  assert.equal(await serversBox.inputValue(), initialServers);

  // Independent dirty tracking + Reset
  const lanInput = lanCard.locator("#lan-hostname-suffix");
  const originalSuffix = await lanInput.inputValue();
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), true);
  assert.equal(await dnsCacheCard.locator('[data-action="save-section"]').isDisabled(), true);
  await lanInput.fill("office.lan");
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), false);
  assert.equal(await dnsCacheCard.locator('[data-action="save-section"]').isDisabled(), true);
  await lanCard.locator('[data-action="reset-section"]').click();
  assert.equal(await lanInput.inputValue(), originalSuffix);
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), true);

  // Client-side validation blocks invalid DNS cache write without hitting network; back-to-back saves stay hash-synced
  let cacheWrites = 0;
  const watchCache = (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/v1/system/config/edit/dns/cache")) cacheWrites++;
  };
  page.on("request", watchCache);
  const ttlInput = dnsCacheCard.locator("#dns-cache-ttl");
  await ttlInput.fill("-5");
  await dnsCacheCard.locator('[data-action="save-section"]').click();
  await dnsCacheCard.getByRole("alert").waitFor();
  assert.equal(cacheWrites, 0);
  await ttlInput.fill("720");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    dnsCacheCard.locator('[data-action="save-section"]').click(),
  ]);
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();
  assert.equal(await ttlInput.inputValue(), "720");
  await ttlInput.fill("780");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/dns/cache") && res.status() === 200),
    dnsCacheCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(cacheWrites, 2);
  page.off("request", watchCache);

  // Auto-reveal collapsed Advanced fields when an advanced field fails validation
  const connectCard = page.locator('[data-slot="config-connect-metric"]');
  const advToggle = connectCard.locator('[data-slot="advanced-disclosure-trigger"]');
  await advToggle.click();
  await connectCard.locator("#connect-cleanup-budget").fill("90");
  await advToggle.click();
  assert.equal(await advToggle.getAttribute("aria-expanded"), "false");
  await connectCard.locator('[data-action="save-section"]').click();
  assert.equal(await advToggle.getAttribute("aria-expanded"), "true");
  await connectCard.locator("#connect-cleanup-budget-error").waitFor();
  await connectCard.locator('[data-action="reset-section"]').click();
  await advToggle.click();

  // Omitted minimal router configs: honest placeholders, preserved omitted backend & lan enable=true, disabled sync
  const minimalBodies = {};
  const captureMinimal = (req) => {
    if (req.method() !== "POST") return;
    if (req.url().endsWith("/config/edit/metric/connect")) minimalBodies.connect = req.postDataJSON();
    if (req.url().endsWith("/config/edit/lan_hostname")) minimalBodies.lan = req.postDataJSON();
  };
  page.on("request", captureMinimal);
  await page.goto(`${baseUrl}/?mockMinimalConfig=1#/system/general`);
  await timeCard.locator('[data-slot="time-sync-status"]').waitFor();
  await lanInput.waitFor();
  await connectCard.locator("#connect-retention-1d").waitFor();
  assert.equal(await timeCard.locator('[data-action="sync-time-now"]').isDisabled(), true);
  assert.equal(await timeCard.locator('[data-slot="time-sync-action"]').count(), 0);
  assert.equal(await lanCard.locator("#lan-hostname-enable").getAttribute("aria-checked"), "true");
  assert.match((await lanInput.getAttribute("placeholder")) ?? "", /lan/);
  assert.equal(
    await connectCard.getByRole("radio", { name: copy.general.metrics.backendSqlite, exact: true }).getAttribute("aria-checked"),
    "true",
  );
  await connectCard.locator("#connect-retention-1d").fill("45");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/config/edit/metric/connect") && res.status() === 200),
    connectCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal("backend" in (minimalBodies.connect?.config?.store ?? {}), false);
  await lanInput.fill("lab.arpa");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/config/edit/lan_hostname") && res.status() === 200),
    lanCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(minimalBodies.lan?.new_lan_hostname?.enable, undefined);
  assert.equal(minimalBodies.lan?.new_lan_hostname?.lan_suffix, "lab.arpa");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  page.off("request", captureMinimal);

  // HTTP 409 config.conflict: never auto-retries; shows inline conflict + explicit Reload
  let lanWrites = 0;
  const watchLan = (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/v1/system/config/edit/lan_hostname")) lanWrites++;
  };
  page.on("request", watchLan);
  await page.goto(`${baseUrl}/#/system/general?mockConfigConflict=lan_hostname`);
  await lanInput.waitFor();
  await lanInput.fill("conflict.lan");
  const [conflictResp] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith("/api/v1/system/config/edit/lan_hostname") && res.status() === 409),
    lanCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(conflictResp.status(), 409);
  await lanCard.locator('[data-slot="config-conflict"]').waitFor();
  assert.equal(lanWrites, 1);
  assert.equal(await lanCard.locator('[data-action="save-section"]').isDisabled(), true);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/lan_hostname")),
    lanCard.locator('[data-action="reload-config"]').click(),
  ]);
  await lanCard.locator('[data-slot="config-conflict"]').waitFor({ state: "hidden" });
  await lanInput.fill("resolved.lan");
  await Promise.all([
    page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/api/v1/system/config/edit/lan_hostname") && res.status() === 200),
    page.waitForResponse((res) => res.request().method() === "GET" && res.url().endsWith("/api/v1/system/config/edit/lan_hostname") && res.status() === 200),
    lanCard.locator('[data-action="save-section"]').click(),
  ]);
  assert.equal(lanWrites, 2);
  page.off("request", watchLan);

  // Capability gating: absent mem_track / gateway / metric_persistent hides optional cards & avoids probing them
  const forbiddenProbes = [];
  const watchOptional = (req) => {
    if (
      page.url().includes("mockMemory=absent")
      && (req.url().endsWith("/config/edit/self_monitor") || req.url().endsWith("/config/edit/gateway"))
    ) {
      forbiddenProbes.push(req.url());
    }
  };
  page.on("request", watchOptional);
  await page.goto(`${baseUrl}/?mockMemory=absent&mockGateway=absent&mockPersistent=absent#/system/general`);
  await page.locator('[data-slot="config-connect-metric"]').filter({ hasText: copy.general.metrics.persistentUnavailable }).waitFor();
  assert.equal(await page.locator('[data-slot="config-self-monitor"]').count(), 0);
  assert.equal(await page.locator('[data-slot="config-gateway"]').count(), 0);
  assert.deepEqual(forbiddenProbes, []);
  assert.doesNotMatch(await page.locator("main").innerText(), /\b(?:mem_track|metric_persistent|gateway)\b/);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  page.off("request", watchOptional);

  // --- 2. /system/appearance: palette, mode, custom color, sliders & reset all ---
  await page.goto(`${baseUrl}/#/system/appearance`);
  await page.locator('[data-slot="appearance-preview"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  await page.locator('[data-slot="appearance-presets"] [data-palette="pine"]').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.vistaPalette), "pine");

  await page.locator('[data-slot="appearance-basics"]').getByRole("radio", { name: copy.appearance.dark, exact: true }).click();
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), true);

  const accentHexInput = page.locator('[data-slot="appearance-custom-colors"] [data-color-role="accent"] input:not([type="color"])');
  await accentHexInput.fill("#2288ee");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--palette-accent")), "#2288ee");

  await page.locator('[data-action="reset-appearance"]').click();
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.vistaPalette), "vista");
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), false);
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

async function checkTrafficAttributionFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;
  await page.goto(`${baseUrl}/#/insights/traffic`);
  const table = page.locator('[data-slot="traffic-attribution-table"]');
  await table.waitFor();
  await table.locator('[data-slot="view-presets"]').waitFor();
  await table.locator('[data-slot="query-search"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Unified embedded workbench card + scope echo badge
  assert.equal(await table.getAttribute("data-variant"), "embedded");
  const expectedHistScope = copy.insights.traffic.table.scopeEcho
    .replace("{{window}}", copy.insights.traffic.windowLong["5m"])
    .replace("{{direction}}", copy.insights.traffic.directions.total);
  await table.locator('[data-slot="badge"]').filter({ hasText: expectedHistScope }).waitFor();

  // Historical long-tail row group renders and expands cleanly
  const longTailGroup = table.locator('[data-slot="row-group"] button').first();
  if (await longTailGroup.count()) {
    await longTailGroup.click();
    assert.equal(await longTailGroup.getAttribute("aria-expanded"), "true");
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  }

  // Search filtering + empty recovery button restores results cleanly
  const searchInput = table.locator('[data-slot="query-search"] input');
  await searchInput.fill("zzznomatch999");
  const emptyFiltered = table.locator('[data-slot="empty-result"][data-kind="filtered"]');
  await emptyFiltered.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await emptyFiltered.getByRole("button").first().click();
  await emptyFiltered.waitFor({ state: "hidden" });

  // Desktop: dual facet open/close (no infinite loop), sorting, and multi-flow row expansion + filter-only-flow lock release
  // Mobile: filter & sort drawer
  if (!isMobile) {
    const facets = table.locator('[data-slot="facet-popover"]');
    const facetCount = await facets.count();
    assert.ok(facetCount >= 2, `Expected >= 2 desktop facets on traffic table, got ${facetCount}`);
    await facets.nth(0).click();
    await facets.nth(1).click();
    await page.keyboard.press("Escape");
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);

    const firstSortBtn = table.locator('[data-slot="sort-header"] button').first();
    await firstSortBtn.click();
    const ariaSort = await table.locator('[data-slot="sort-header"]').first().getAttribute("aria-sort");
    assert.ok(ariaSort === "ascending" || ariaSort === "descending");

    // Pointer click on a table row must NOT activate keyboard focus chrome; keyboard j/ArrowDown does.
    const firstRow = table.locator('tbody tr[data-row-id]').first();
    await firstRow.locator("td").nth(2).click();
    assert.equal(await firstRow.getAttribute("data-focused"), null);
    await page.keyboard.press("ArrowDown");
    assert.equal(await table.locator('tbody tr[data-focused="true"]').count(), 1);
    await page.keyboard.press("Escape");
    assert.equal(await table.locator('tbody tr[data-focused="true"]').count(), 0);

    const clusterBtn = table.locator('[data-slot="flow-dot-cluster"]').first();
    if (await clusterBtn.count()) {
      await clusterBtn.click();
      assert.equal(await clusterBtn.getAttribute("aria-expanded"), "true");
      assert.deepEqual(await inspectPageInvariants(page, viewport), []);
      // Clicking "Filter only this flow" replaces route filter and collapses multi-flow device to single flow
      const filterOnlyBtn = table.locator(`button[aria-label="${copy.insights.traffic.table.filterOnlyFlow}"]`).first();
      await filterOnlyBtn.click({ force: true });
      await table.locator('[data-slot="active-filter-bar"]').waitFor();
      await table.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: copy.collection.clearAll }).click();
    }
  } else {
    await table.locator('[data-action="open-mobile-filters"]').click();
    const drawer = page.locator('[data-slot="drawer"]');
    await drawer.waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);

    // Select two flows so Exit facet keeps >= 2 exits under cross-projection, then select an Exit too.
    const routeGroup = drawer.locator('[data-facet-group="route"]');
    const exitGroup = drawer.locator('[data-facet-group="exit"]');
    const routeOpts = routeGroup.locator('button[aria-pressed]');
    const routeCount = await routeOpts.count();
    assert.ok(routeCount >= 2, `Expected >= 2 mobile Flow facet options, got ${routeCount}`);
    await routeOpts.nth(0).click();
    await routeOpts.nth(1).click();
    const exitOpts = exitGroup.locator('button[aria-pressed]');
    const exitCount = await exitOpts.count();
    assert.ok(exitCount >= 2, `Expected >= 2 mobile Exit facet options, got ${exitCount}`);
    await exitOpts.nth(0).click();
    assert.equal(await drawer.locator('[data-facet-group] button[aria-pressed="true"]').count(), 3);

    // One-click atomic clear must clear BOTH route and exit facets in a single commit.
    await drawer.getByRole("button", { name: copy.collection.mobileClearAll }).click();
    assert.equal(await drawer.locator('[data-facet-group] button[aria-pressed="true"]').count(), 0);
    await drawer.getByRole("button", { name: copy.collection.mobileDone }).click();
    await drawer.waitFor({ state: "hidden" });
    assert.equal(await table.locator('[data-slot="active-filter-bar"]').count(), 0);
    assert.ok(!page.url().includes("route=") && !page.url().includes("exit="));
  }

  // Switch to Live window -> LiveLock + silent group appear, scope badge updates to Live, and expanded lock releases
  const liveWindowBtn = page.getByRole("radio", { name: copy.insights.traffic.windows.live, exact: true });
  await liveWindowBtn.click();
  const expectedLiveScope = copy.insights.traffic.table.scopeEcho
    .replace("{{window}}", copy.insights.traffic.windows.live)
    .replace("{{direction}}", copy.insights.traffic.directions.total);
  await table.locator('[data-slot="badge"]').filter({ hasText: expectedLiveScope }).waitFor();
  const liveLock = table.locator('[data-slot="live-lock"]');
  await liveLock.waitFor();
  await liveLock.click();
  assert.equal(await liveLock.getAttribute("data-state"), "frozen");
  await liveLock.click();
  await page.mouse.move(0, 0);
  const silentGroup = table.locator('[data-slot="row-group"] button').first();
  if (await silentGroup.count()) {
    await silentGroup.click();
    assert.equal(await silentGroup.getAttribute("aria-expanded"), "true");
  }
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Same-page deep-link `?ip=192.0.2.30` -> Back navigation must restore cleanly without infinite REPLACE
  await page.goto(`${baseUrl}/#/insights/traffic`);
  await table.waitFor();
  await page.goto(`${baseUrl}/#/insights/traffic?ip=192.0.2.30`);
  const activeBar = table.locator('[data-slot="active-filter-bar"]');
  await activeBar.filter({ hasText: "192.0.2.30" }).waitFor();
  assert.ok((await table.innerText()).includes("Living Room TV"));
  await page.goBack();
  await activeBar.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#/insights/traffic");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Deep-link `?flow=102` resolves human-readable flow name ("HK Stream") in ActiveFilterBar
  await page.goto(`${baseUrl}/#/insights/traffic?flow=102`);
  await activeBar.filter({ hasText: "HK Stream" }).waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

async function checkDevicesFlow(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;
  await page.goto(`${baseUrl}/#/devices`);
  const workbench = page.locator('[data-slot="devices-workbench"]');
  await workbench.waitFor();
  await workbench.locator('[data-slot="view-presets"]').waitFor();
  await workbench.locator('[data-slot="query-search"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // ViewPresets filter strip with group divider: click Static IP, Unnamed, Name mismatch, then back to All
  const presets = workbench.locator('[data-slot="view-presets"]');
  assert.equal(await presets.locator('[data-slot="view-preset-divider"]').count(), 1);
  for (const label of [
    copy.devices.presets.static,
    copy.devices.presets.unnamed,
    copy.devices.presets.mismatch,
    copy.devices.presets.all,
  ]) {
    await presets.getByRole("tab", { name: new RegExp(`^${label}`) }).click();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  }

  // Tokenized search (`status:registered` must exclude unregistered hosts even in English) + empty recovery
  const searchInput = workbench.locator('[data-slot="query-search"] input');
  await searchInput.fill("status:registered");
  await searchInput.blur();
  const activeBar = workbench.locator('[data-slot="active-filter-bar"]');
  await activeBar.waitFor();
  assert.ok(!(await workbench.innerText()).includes("android-9f8e7d6c5b4a3210-pixel"));
  await activeBar.getByRole("button", { name: copy.collection.clearAll }).click();
  await activeBar.waitFor({ state: "hidden" });

  await searchInput.fill("source:static");
  await searchInput.blur();
  await activeBar.waitFor();
  await activeBar.getByRole("button", { name: copy.collection.clearAll }).click();
  await activeBar.waitFor({ state: "hidden" });

  await searchInput.fill("zzznomatch999");
  await searchInput.blur();
  const emptyFiltered = workbench.locator('[data-slot="empty-result"][data-kind="filtered"]');
  await emptyFiltered.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await emptyFiltered.getByRole("button").first().click();
  await emptyFiltered.waitFor({ state: "hidden" });

  // Desktop facets, sorting, LiveLock vs Mobile filter drawer
  if (!isMobile) {
    const facets = workbench.locator('[data-slot="facet-popover"]');
    assert.equal(await facets.count(), 3, "Expected Interface, IP Source, and Tags facets on power scenario");
    await facets.nth(0).click();
    await page.keyboard.press("Escape");

    // Verify onboarding scenario auto-hides Interface (<=1) and Tags (0) facets, leaving only IP Source
    const previewBar = page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first();
    await previewBar.getByRole("button", { name: copy.preview.onboarding, exact: true }).click();
    await workbench.locator('[data-slot="view-presets"]')
      .getByRole("tab", { name: new RegExp(`^${copy.devices.presets.all}\\s*3$`) })
      .waitFor();
    assert.equal(await facets.count(), 1, "Expected Tags (0) and Interface (<=1) facets auto-hidden on onboarding");
    await previewBar.getByRole("button", { name: copy.preview.power, exact: true }).click();
    await workbench.locator('[data-slot="facet-popover"]').nth(2).waitFor();

    const sortBtn = workbench.locator('[data-slot="sort-header"] button').first();
    await sortBtn.click();
    const ariaSort = await workbench.locator('[data-slot="sort-header"]').first().getAttribute("aria-sort");
    assert.ok(ariaSort === "ascending" || ariaSort === "descending");

    const liveLock = workbench.locator('[data-slot="live-lock"]');
    await liveLock.click();
    assert.equal(await liveLock.getAttribute("data-state"), "frozen");
    await liveLock.click();
  } else {
    await workbench.locator('[data-action="open-mobile-filters"]').click();
    const drawer = page.locator('[data-slot="drawer"]');
    await drawer.waitFor();
    assert.deepEqual(await inspectPageInvariants(page, viewport), []);
    await drawer.getByRole("button", { name: copy.collection.mobileDone }).click();
    await drawer.waitFor({ state: "hidden" });
  }

  // Desktop CopyChip must NOT open the modal; clicking non-name cell on the row MUST open centered wide modal
  const dialog = page.locator('[data-slot="dialog"][data-size="wide"]');
  if (!isMobile) {
    const tvRow = workbench.locator('tbody tr[data-row-id="device:dev-tv"]');
    await tvRow.locator('[data-slot="copy-chip"]').first().click();
    assert.equal(await dialog.count(), 0);
    await tvRow.locator("td").nth(2).click();
  } else {
    await workbench.locator('[data-row-id="device:dev-tv"]').click();
  }
  await dialog.waitFor();
  await dialog.locator('[data-slot="presence-ribbon"]').waitFor();
  const dialogHeaderText = await dialog.innerText();
  assert.ok(!dialogHeaderText.includes(`${copy.status.online} · ${copy.status.online}`));
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Context deep links present
  assert.ok((await dialog.locator('a[href*="/insights/traffic?ip="]').count()) >= 1);
  assert.ok((await dialog.locator('a[href*="/insights/connections?src="]').count()) >= 1);

  // Pin current IP quick action fills static IPv4 & reveals renewal notice
  await dialog.locator('[data-action="pin-current-ip"]').click();
  await dialog.locator('[data-slot="pin-ip-notice"]').waitFor();
  assert.equal(await dialog.locator("#device-static-ipv4").inputValue(), "192.0.2.30");

  // Collapsible Advanced DHCP toggles open cleanly and rejects server-managed filter option 3 locally
  const advBtn = dialog.locator('[data-action="toggle-advanced-dhcp"]');
  assert.equal(await advBtn.getAttribute("aria-expanded"), "false");
  await advBtn.click();
  assert.equal(await advBtn.getAttribute("aria-expanded"), "true");
  await dialog.locator("#device-dhcp-filter-code").fill("3");
  await dialog.locator('[data-action="add-dhcp-filter"]').click();
  await dialog.locator('[data-slot="device-advanced-dhcp"] [data-slot="form-error"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Create a new tag inline inside the modal
  await dialog.locator('[data-action="add-device-tag"]').click();
  await dialog.locator('[data-slot="device-tags-field"] input').fill("Gaming");
  await dialog.locator('[data-action="submit-device-tag"]').click();
  await page.locator('[data-slot="toast"] [role="status"]').waitFor();

  // Save device edits
  await dialog.locator('[data-action="save-device"]').click();
  await dialog.waitFor({ state: "hidden" });

  // Add a manual device via toolbar button, then delete it behind ConfirmDialog
  await workbench.locator('[data-action="add-device"]').click();
  await dialog.waitFor();
  await dialog.locator("#device-name").fill("Lab Switch");
  await dialog.locator("#device-mac").fill("02:cc:30:00:99:01");
  await dialog.locator('[data-action="save-device"]').click();
  await dialog.waitFor({ state: "hidden" });

  await searchInput.fill("Lab Switch");
  await searchInput.blur();
  const addedTrigger = isMobile
    ? workbench.locator('[data-slot="data-list"] button').filter({ hasText: "Lab Switch" }).first()
    : workbench.locator('tbody tr button').filter({ hasText: "Lab Switch" }).first();
  await addedTrigger.waitFor();
  await addedTrigger.click();
  await dialog.waitFor();
  await dialog.locator('[data-action="delete-device"]').click();
  const confirmDialog = page.locator('[data-slot="dialog"][data-size="compact"]');
  await confirmDialog.waitFor();
  await confirmDialog.getByRole("button", { name: copy.devices.modal.actions.deleteConfirmAction }).click();
  await dialog.waitFor({ state: "hidden" });
  await searchInput.fill("");
  await searchInput.blur();

  // Deep link `?ip=192.0.2.20` and `?device=dev-nas` (browser Back closes URL-opened modal cleanly)
  await page.goto(`${baseUrl}/#/devices?ip=192.0.2.20`);
  await activeBar.filter({ hasText: "192.0.2.20" }).waitFor();
  assert.ok((await workbench.innerText()).includes("Home NAS"));

  await page.goto(`${baseUrl}/#/devices`);
  await workbench.waitFor();
  await page.goto(`${baseUrl}/#/devices?device=dev-nas`);
  await dialog.waitFor();
  assert.ok((await dialog.innerText()).includes("Home NAS"));
  await page.goBack();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#/devices");

  // Closing a URL-opened modal via Escape also clears `?device=` in-place
  await page.goto(`${baseUrl}/#/devices?device=dev-nas`);
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(!page.url().includes("device="));
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
}

async function checkInsightsFlows(page, baseUrl, viewport, copy) {
  const isMobile = viewport.width < 768;

  // --- Page 1: /insights/connections ---
  await page.goto(`${baseUrl}/#/insights/connections`);
  const connWorkbench = page.locator('[data-slot="connections-workbench"]');
  await connWorkbench.waitFor();
  const liveView = connWorkbench.locator('[data-slot="connections-live-view"]');
  await liveView.waitFor();
  await connWorkbench.locator('[data-slot="connections-global-strip"]').waitFor();

  // Critical UX: Live Connections MUST start order-frozen by default (`LiveLock` engaged).
  const liveLock = liveView.locator('[data-slot="live-lock"]');
  await liveLock.waitFor();
  const initialLockState = await liveLock.getAttribute("data-state");
  assert.ok(
    initialLockState === "frozen" || initialLockState === "pending",
    `Expected Live Connections LiveLock to start frozen/pending, got "${initialLockState}"`,
  );
  assert.equal(await liveLock.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // LoadMoreBar slices 620 power-scenario rows cleanly; clicking row opens centered wide ModalDialog.
  await liveView.locator('[data-slot="load-more-bar"]').waitFor();
  if (!isMobile) {
    await liveView.locator('tbody tr[data-row-id]').first().locator("td").nth(5).click();
  } else {
    await liveView.locator('[data-slot="data-list"] li button').first().click();
  }
  const dialog = page.locator('[data-slot="dialog"][data-size="wide"]');
  await dialog.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Search filtering + empty recovery restores live rows.
  const connSearch = liveView.locator('[data-slot="query-search"] input');
  await connSearch.fill("zzznomatch999");
  const connEmpty = liveView.locator('[data-slot="empty-result"][data-kind="filtered"]');
  await connEmpty.waitFor();
  await connEmpty.getByRole("button").first().click();
  await connEmpty.waitFor({ state: "hidden" });

  // Deep-link URL params (?src=&proto=) populate ActiveFilterBar cleanly.
  await page.goto(`${baseUrl}/#/insights/connections?src=192.0.2.30&proto=tcp`);
  const connActiveBar = page.locator('[data-slot="connections-live-view"] [data-slot="active-filter-bar"]');
  await connActiveBar.filter({ hasText: "192.0.2.30" }).waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Switch SegmentedControl to History tab, verify server-side pagination, anchored window, src_port sort + detail modal.
  const histEndTimes = [];
  const observeHistoryReq = (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/api/v1/metrics/connections/history") {
      histEndTimes.push(url.searchParams.get("end_time"));
    }
  };
  page.on("request", observeHistoryReq);
  await page.goto(`${baseUrl}/#/insights/connections?tab=history`);
  const histView = page.locator('[data-slot="connections-history-view"]');
  await histView.waitFor();
  await histView.locator('[data-slot="server-pager"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Verify `sort_key=port` affordance sits on Source column (NOT Destination) on desktop.
  if (!isMobile) {
    await histView.locator('tbody tr[data-row-id]').first().waitFor();
    const headers = histView.locator('[data-slot="sort-header"]');
    assert.equal(await headers.nth(1).locator("button").count(), 1);
    assert.equal(await headers.nth(2).locator("button").count(), 0);
  } else {
    await histView.locator('[data-slot="data-list"] li button').first().waitFor();
  }

  // Paging keeps anchored `end_time` steady rather than sliding with Date.now().
  const histNextBtn = histView.locator('[data-slot="server-pager"]').getByRole("button", { name: copy.connections.history.nextPage });
  if (await histNextBtn.isEnabled()) {
    const page2Resp = page.waitForResponse((res) => res.url().includes("/api/v1/metrics/connections/history") && res.url().includes("offset=50"));
    await histNextBtn.click();
    await page2Resp;
    assert.ok(histEndTimes.length >= 2);
    assert.equal(histEndTimes.at(-1), histEndTimes.at(-2));
  }
  page.off("request", observeHistoryReq);

  if (!isMobile) {
    await histView.locator('tbody tr[data-row-id]').first().locator("td").nth(5).click();
  } else {
    await histView.locator('[data-slot="data-list"] li button').first().click();
  }
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Switch to IP Stats and Interface Metrics tabs.
  await page.getByRole("radio", { name: copy.connections.tabs.ip, exact: true }).click();
  await page.locator('[data-slot="connections-ip-view"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  await page.getByRole("radio", { name: copy.connections.tabs.iface, exact: true }).click();
  await page.locator('[data-slot="connections-iface-view"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Aggregate metric status `failed` (unrelated collector error) shows non-blocking warning while keeping data live.
  await page.goto(`${baseUrl}/?mockMetrics=partial_fail#/insights/connections`);
  await page.locator('[data-slot="metric-status-warning"]').waitFor();
  await page.locator('[data-slot="connections-live-view"]').waitFor();
  assert.equal(await page.locator('[data-slot="connections-collector-disabled"]').count(), 0);

  // Transient capabilities HTTP 503 shows retryable probe error, NOT "not enabled".
  await page.goto(`${baseUrl}/?mockCaps=503#/insights/connections?tab=history`);
  await page.locator('[data-slot="connections-history-probe-error"]').waitFor();
  assert.equal(await page.locator('[data-slot="connections-history-unavailable"]').count(), 0);

  // Live endpoint 404 renders honest unavailable state rather than measured empty.
  await page.goto(`${baseUrl}/?mockLive=missing#/insights/connections`);
  await page.locator('[data-slot="connections-live-unavailable"]').waitFor();

  // Honest gating when persisted history is unavailable: NEVER render raw `metric_persistent`.
  await page.goto(`${baseUrl}/?mockHistory=absent#/insights/connections?tab=history`);
  const histUnavail = page.locator('[data-slot="connections-history-unavailable"]');
  await histUnavail.waitFor();
  assert.doesNotMatch(await connWorkbench.innerText(), /metric_persistent/);

  // Honest collector-disabled state: never fakes zero.
  await page.goto(`${baseUrl}/?mockMetrics=disabled#/insights/connections`);
  await page.locator('[data-slot="connections-collector-disabled"]').waitFor();

  // --- Page 2: /insights/dns ---
  await page.goto(`${baseUrl}/#/insights/dns`);
  const dnsWorkbench = page.locator('[data-slot="dns-logs-workbench"]');
  await dnsWorkbench.waitFor();
  await dnsWorkbench.locator('[data-slot="dns-summary-strip"]').waitFor();
  const dnsTable = dnsWorkbench.locator('[data-slot="dns-logs-table"]');
  await dnsTable.waitFor();
  await dnsTable.locator('[data-slot="dns-server-pager"]').waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // DNS log presets render clean label-only pills (no contradictory 5m-summary numbers).
  const allPresetText = (await dnsTable.getByRole("tab").first().innerText()).trim();
  assert.equal(allPresetText, copy.dnsLogs.presets.all);

  // Typing tokenized query preserves spaces verbatim and debounces requests (no per-keystroke storm).
  const dnsSearch = dnsTable.locator('[data-slot="query-search"] input');
  let dnsSearchReqs = 0;
  const countDnsReqs = (req) => {
    if (new URL(req.url()).pathname === "/api/v1/metrics/dns/history") dnsSearchReqs++;
  };
  page.on("request", countDnsReqs);
  await dnsSearch.click();
  await dnsSearch.pressSequentially("type:A src:192.0.2.30", { delay: 15 });
  assert.equal(await dnsSearch.inputValue(), "type:A src:192.0.2.30");
  await dnsTable.locator('[data-slot="active-filter-bar"]').filter({ hasText: "192.0.2.30" }).waitFor();
  assert.ok(dnsSearchReqs <= 2, `Expected debounced DNS search (<=2 requests), got ${dnsSearchReqs}`);
  page.off("request", countDnsReqs);
  await dnsTable.locator('[data-slot="active-filter-bar"]').getByRole("button", { name: copy.collection.clearAll }).click();

  // Quick preset filter ([Slow >200ms] & [Blocked]) updates ActiveFilterBar honestly.
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.slow }).click();
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.block }).click();
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.all }).click();

  // Click a DNS log row -> centered wide ModalDialog -> "Trace domain" opens DomainTraceDrawer.
  if (!isMobile) {
    await dnsTable.locator('tbody tr[data-row-id]').first().locator("td").nth(3).click();
  } else {
    await dnsTable.locator('[data-slot="data-list"] li button').first().click();
  }
  await dialog.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await dialog.locator('[data-action="trace-dns-domain"]').click();
  await dialog.waitFor({ state: "hidden" });
  const traceDrawer = page.locator('[data-slot="drawer"]');
  await traceDrawer.waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);
  await page.keyboard.press("Escape");
  await traceDrawer.waitFor({ state: "hidden" });

  // Outcome preset replaces conflicting `?status=normal` token cleanly.
  await page.goto(`${baseUrl}/#/insights/dns?status=normal`);
  await dnsTable.locator('[data-slot="active-filter-bar"]').waitFor();
  const blockRespPromise = page.waitForResponse((res) =>
    res.url().includes("/api/v1/metrics/dns/history") && new URL(res.url()).searchParams.get("status") === "block",
  );
  await dnsTable.getByRole("tab", { name: copy.dnsLogs.presets.block }).click();
  await blockRespPromise;

  // Deep-link URL params (?domain=&status=) work cleanly.
  await page.goto(`${baseUrl}/#/insights/dns?domain=blocked.example&status=block`);
  const dnsActiveBar = page.locator('[data-slot="dns-logs-table"] [data-slot="active-filter-bar"]');
  await dnsActiveBar.filter({ hasText: "blocked.example" }).waitFor();
  assert.deepEqual(await inspectPageInvariants(page, viewport), []);

  // Partial collector failure keeps DNS summary & logs live with non-blocking warning.
  await page.goto(`${baseUrl}/?mockMetrics=partial_fail#/insights/dns`);
  await page.locator('[data-slot="metric-status-warning"]').waitFor();
  await page.locator('[data-slot="dns-logs-table"]').waitFor();
  assert.equal(await page.locator('[data-slot="dns-collector-disabled"]').count(), 0);

  // Transient capabilities HTTP 503 shows probe error rather than false "not enabled".
  await page.goto(`${baseUrl}/?mockCaps=503#/insights/dns`);
  await page.locator('[data-slot="dns-history-probe-error"]').waitFor();
  assert.equal(await page.locator('[data-slot="dns-history-unavailable"]').count(), 0);

  // Honest gating when persisted DNS history is unavailable: summary stays visible, logs show explanation.
  await page.goto(`${baseUrl}/?mockHistory=absent#/insights/dns`);
  await page.locator('[data-slot="dns-summary-strip"]').waitFor();
  await page.locator('[data-slot="dns-history-unavailable"]').waitFor();
  assert.doesNotMatch(await dnsWorkbench.innerText(), /metric_persistent/);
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

async function checkSidebarFlow(page, baseUrl, viewport, locale, copy) {
  await page.goto(`${baseUrl}/#/`);
  const sidebar = page.locator('[data-slot="sidebar"]');
  const toggle = page.locator('[data-slot="sidebar-toggle"]:visible');
  await sidebar.waitFor({ state: "attached" });
  if (viewport.width < 768) {
    assert.equal(await sidebar.isVisible(), false);
    assert.equal(await toggle.count(), 0);
    assert.equal(await page.locator("nav.fixed a").count(), 5);
    return;
  }

  async function checkMode(mode, width) {
    await sidebar.and(page.locator(`[data-mode="${mode}"]`)).waitFor({ state: "attached" });
    assert.equal(await sidebar.evaluate((el) => el.getBoundingClientRect().width), width);
  }

  await checkMode(...(viewport.width < 1280 ? ["rail", 56] : ["expanded", 236]));
  if (viewport.width !== 1024) return;
  const switchViewport = (width) => page.setViewportSize({ width, height: viewport.height });
  await switchViewport(1280);
  await checkMode("expanded", 236);
  await dragTo(320);
  await checkMode("expanded", 280);
  await switchViewport(viewport.width);
  await checkMode("rail", 56);
  await switchViewport(1280);
  await checkMode("expanded", 280);
  await page.evaluate(() => window.localStorage.removeItem("landscape_vista_sidebar_v1"));
  await switchViewport(viewport.width);
  await page.reload();
  await checkMode("rail", 56);
  await page.locator('[data-guide="cores"]').waitFor();
  async function captureSidebar(mode) {
    if (!screenshotDir || locale !== "zh-CN") return;
    fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, `1024-sidebar-${mode}.png`), animations: "disabled" });
  }
  await captureSidebar("rail");

  const scenarios = page.locator('[data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"]:visible').first();
  for (const scenario of ["onboarding", "home", "incident", "power"]) {
    const button = scenarios.getByRole("button", { name: copy.preview[scenario], exact: true });
    if (await button.getAttribute("aria-pressed") !== "true") {
      await Promise.all([
        page.waitForResponse((response) => response.url().includes("/api/v1/") && response.ok()),
        button.click(),
      ]);
    }
    await button.and(page.locator('[aria-pressed="true"]')).waitFor();
    await checkMode("rail", 56);
  }

  const devices = sidebar.getByRole("link", { name: copy.nav.devices });
  await devices.hover();
  const tip = page.getByRole("tooltip", { name: copy.nav.devices });
  await tip.waitFor();
  assert.ok((await tip.boundingBox()).x >= 50);

  await toggle.press("Enter");
  await checkMode("hidden", 0);
  await toggle.and(page.locator("header button:focus")).waitFor();
  await captureSidebar("hidden");
  await toggle.press("Enter");
  await checkMode("expanded", 236);
  await toggle.and(sidebar.locator("button:focus")).waitFor();
  await captureSidebar("expanded");

  async function dragTo(x) {
    const { x: left, y, width } = await sidebar.locator('[data-slot="sidebar-splitter"]').boundingBox();
    await page.mouse.move(left + width / 2, y + 150);
    await page.mouse.down();
    await page.mouse.move(x, y + 150, { steps: 8 });
    await page.mouse.up();
  }

  await dragTo(259);
  const resized = await sidebar.evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(resized >= 256 && resized <= 262, `Unexpected drag width ${resized}`);
  await page.reload();
  await checkMode("expanded", resized);
  await dragTo(100);
  await checkMode("rail", 56);
  await dragTo(20);
  await checkMode("hidden", 0);
  await page.reload();
  await checkMode("hidden", 0);
  await toggle.click();
  await checkMode("expanded", resized);

  await page.evaluate(() => window.localStorage.removeItem("landscape_vista_sidebar_v1"));
  await page.reload();
  await checkMode("rail", 56);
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

function loadLocaleCopy(locale) {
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
    await checkSharedControls(browser);
    for (const locale of LOCALES) {
      const copy = loadLocaleCopy(locale);
      for (const viewport of VIEWPORTS) {
        console.log(`Checking ${viewport.name} · ${locale}`);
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
          if (viewport.width === 390 || viewport.width === 1920) await checkGatewayFlow(page, baseUrl, viewport, locale, copy);
          await checkSidebarFlow(page, baseUrl, viewport, locale, copy);
          await checkBackupFlow(page, baseUrl, viewport, locale, copy);
          await checkPasswordFlow(page, baseUrl, copy);
          await checkSystemPagesFlow(page, baseUrl, viewport, copy);
          await checkTrafficAttributionFlow(page, baseUrl, viewport, copy);
          await checkDevicesFlow(page, baseUrl, viewport, copy);
          await checkInsightsFlows(page, baseUrl, viewport, copy);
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
    `UI check passed (${routes.length} routes x ${VIEWPORTS.length} viewports x ${LOCALES.length} locales = ${routes.length * VIEWPORTS.length * LOCALES.length} checks, plus shared controls, contrast, sidebar, general, appearance, backup, password, traffic, devices, connections, dns, memory, compatibility, sign-in and sign-out flows).`,
  );
}

main().catch((err) => {
  console.error("UI check crashed:", err);
  process.exit(1);
});
