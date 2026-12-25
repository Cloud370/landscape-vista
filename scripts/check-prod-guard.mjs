import fs from "node:fs";
import path from "node:path";

const distDir = path.resolve(process.cwd(), "dist/web");
if (!fs.existsSync(distDir)) {
  console.error("Production dist/web/ does not exist. Run `pnpm build` first.");
  process.exit(1);
}

const forbiddenFiles = ["mockServiceWorker.js"];
const forbiddenSubstrings = [
  "mockServiceWorker.js", "VISTA_DEV_PREVIEW_TOOLBAR", "landscape_vista_mock_scenario", "blocked.example",
  "/api/v1/vista/overview", "/__vista/capture", "VISTA_CAPTURE_FILE",
  "landscape_vista_mock_session", "vista-demo", "auth.fillDemo", "auth.demoConnection", "demo-fill",
  "routerVersion", "vista-edge", "landscape_vista_mock_compat",
  "mockPassword", "mockMemory", "vista_demo_backup", "security.demoUpdated", "backup.demoHint", "backup.demoStaged",
  "common.demoErrorDesc", "离线演示数据加载失败", "Couldn’t load the demo snapshot", "Mock 模式", "mock scenario",
  "改密演示完成", "离线演示请使用", "恢复演示完成",
  "Password change simulated", "Keep real backups out of the demo", "Restore simulated",
  "填入演示账号", "Fill demo credentials", "离线演示，仅在本机验证", "Offline demo · Verified in this browser",
];
let hasAppearance = false;
const errors = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (forbiddenFiles.includes(entry.name)) {
      errors.push(`Forbidden mock asset in production dist/web/: ${path.relative(distDir, full)}`);
    }
    if (entry.name.endsWith(".js") || entry.name.endsWith(".html")) {
      if (entry.name.endsWith(".js") && fs.statSync(full).size >= 500_000) {
        errors.push(`Production JS chunk must be below 500 kB: ${path.relative(distDir, full)}`);
      }
      const text = fs.readFileSync(full, "utf8");
      if (text.includes("landscape_vista_appearance_v1")) hasAppearance = true;
      for (const token of forbiddenSubstrings) {
        if (text.includes(token)) {
          errors.push(`Forbidden mock/dev marker "${token}" leaked into ${path.relative(distDir, full)}`);
        }
      }
    }
  }
}

walk(distDir);
if (!hasAppearance) errors.push("The production appearance editor is missing from dist/web/.");

if (errors.length > 0) {
  console.error("Production build guard failed:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log("Production build guard passed: dist/web/ is clean of mock/dev artifacts.");
