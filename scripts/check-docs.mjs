import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const routesPath = path.join(root, "src/router/routes.ts");
const archPath = path.join(root, "docs/architecture.md");

const routesSource = fs.readFileSync(routesPath, "utf8");
const archSource = fs.readFileSync(archPath, "utf8");

// Extract every registered route path and detect parent containers that own subRoutes.
const sectionMatches = [...routesSource.matchAll(/path:\s*"([^"]+)"/g)].map((m) => m[1]);
const parentPaths = new Set();
for (const pathVal of sectionMatches) {
  if (pathVal === "/" || pathVal === "/login") continue;
  const hasChild = sectionMatches.some(
    (other) => other !== pathVal && other.startsWith(`${pathVal}/`),
  );
  if (hasChild) parentPaths.add(pathVal);
}

const leafPaths = [...new Set(sectionMatches)].filter(
  (p) => p !== "/login" && !parentPaths.has(p),
);

const errors = [];
for (const routePath of leafPaths) {
  const escaped = routePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tablePattern = new RegExp(`\\|\\s*\`${escaped}\`\\s*\\|`);
  if (!tablePattern.test(archSource)) {
    errors.push(`Route ${routePath} in src/router/routes.ts is missing from docs/architecture.md mapping table`);
  }
}

if (errors.length > 0) {
  console.error("docs check failed:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`docs check passed (${leafPaths.length} leaf routes synced with docs/architecture.md).`);
