import fs from "node:fs";
import path from "node:path";

const localesDir = path.resolve(process.cwd(), "src/i18n/locales");

function listLocaleFiles(locale) {
  const dir = path.join(localesDir, locale);
  if (!fs.existsSync(dir)) {
    throw new Error(`Missing locale directory: ${path.relative(process.cwd(), dir)}`);
  }
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort();
}

function flatten(obj, prefix = "", out = new Map()) {
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      flatten(value, fullKey, out);
    } else {
      out.set(fullKey, value);
    }
  }
  return out;
}

function loadLocaleMap(locale, files, errors) {
  const combined = new Map();
  const owners = new Map();
  for (const file of files) {
    const fullPath = path.join(localesDir, locale, file);
    const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    const entries = flatten(parsed);
    for (const [key, value] of entries.entries()) {
      const prev = owners.get(key);
      if (prev) {
        errors.push(`Duplicate translation key in ${locale}: ${key} (${prev} and ${file})`);
        continue;
      }
      owners.set(key, file);
      combined.set(key, value);
    }
  }
  return combined;
}

function extractVars(str) {
  const vars = new Set();
  for (const match of String(str).matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
    vars.add(match[1]);
  }
  return [...vars].sort();
}

const errors = [];
const zhFiles = listLocaleFiles("zh-CN");
const enFiles = listLocaleFiles("en-US");

for (const file of zhFiles) {
  if (!enFiles.includes(file)) errors.push(`Missing en-US locale file: ${file}`);
}
for (const file of enFiles) {
  if (!zhFiles.includes(file)) errors.push(`Missing zh-CN locale file: ${file}`);
}

const zhMap = loadLocaleMap("zh-CN", zhFiles, errors);
const enMap = loadLocaleMap("en-US", enFiles, errors);

for (const key of zhMap.keys()) {
  if (!enMap.has(key)) errors.push(`Missing en-US key: ${key}`);
}
for (const key of enMap.keys()) {
  if (!zhMap.has(key)) errors.push(`Missing zh-CN key: ${key}`);
}

for (const [locale, map] of [
  ["zh-CN", zhMap],
  ["en-US", enMap],
]) {
  for (const [key, val] of map.entries()) {
    if (typeof val !== "string" || val.trim().length === 0) {
      errors.push(`Empty or non-string translation in ${locale}: ${key}`);
      continue;
    }
    if (val.includes("—")) {
      errors.push(`Em-dash (—) is disallowed in UI copy (${locale}: ${key})`);
    }
    if (key.startsWith("settings.") && key.endsWith(".description")) {
      const limit = locale === "zh-CN" ? 36 : 90;
      if (val.length > limit) {
        errors.push(
          `Settings description too long in ${locale} (${key}: ${val.length} > ${limit} chars)`,
        );
      }
    }
  }
}

for (const [key, zhVal] of zhMap.entries()) {
  const enVal = enMap.get(key);
  if (typeof zhVal !== "string" || typeof enVal !== "string") continue;
  const zhVars = extractVars(zhVal);
  const enVars = extractVars(enVal);
  if (zhVars.join(",") !== enVars.join(",")) {
    errors.push(
      `Interpolation mismatch on ${key}: zh-CN=[${zhVars.join(", ")}] vs en-US=[${enVars.join(", ")}]`,
    );
  }
}

if (errors.length > 0) {
  console.error("i18n check failed:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`i18n check passed (${zhMap.size} keys across ${zhFiles.length} domain files synced between zh-CN and en-US).`);
