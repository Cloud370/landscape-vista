import i18n from "i18next";
import { initReactI18next } from "react-i18next";

type LocaleTree = Record<string, unknown>;

function isPlainRecord(value: unknown): value is LocaleTree {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeLocaleModules(modules: Record<string, LocaleTree>): LocaleTree {
  const merged: LocaleTree = {};
  const mergeInto = (target: LocaleTree, source: LocaleTree) => {
    for (const [key, value] of Object.entries(source)) {
      const existing = target[key];
      if (isPlainRecord(existing) && isPlainRecord(value)) {
        mergeInto(existing, value);
      } else {
        target[key] = value;
      }
    }
  };
  for (const filePath of Object.keys(modules).sort()) {
    const chunk = modules[filePath];
    if (chunk) mergeInto(merged, chunk);
  }
  return merged;
}

const zhCN = mergeLocaleModules(
  import.meta.glob<LocaleTree>("./locales/zh-CN/*.json", { eager: true, import: "default" }),
);
const enUS = mergeLocaleModules(
  import.meta.glob<LocaleTree>("./locales/en-US/*.json", { eager: true, import: "default" }),
);

const STORAGE_KEY = "landscape_vista_locale";

function resolveInitialLocale(): "zh-CN" | "en-US" {
  if (typeof window === "undefined") return "zh-CN";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "zh-CN" || saved === "en-US") return saved;
  } catch {
    // Keep browser language detection working when storage is disabled.
  }
  return window.navigator.language.toLowerCase().startsWith("en") ? "en-US" : "zh-CN";
}

export function setAppLocale(locale: "zh-CN" | "en-US"): void {
  void i18n.changeLanguage(locale);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Keep language switch in memory when browser storage is unavailable.
    }
    document.documentElement.lang = locale;
  }
}

const initialLocale = resolveInitialLocale();
if (typeof document !== "undefined") {
  document.documentElement.lang = initialLocale;
}

void i18n.use(initReactI18next).init({
  resources: {
    "zh-CN": { translation: zhCN },
    "en-US": { translation: enUS },
  },
  lng: initialLocale,
  fallbackLng: "zh-CN",
  interpolation: {
    escapeValue: false,
  },
});
