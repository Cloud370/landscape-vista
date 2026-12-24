import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";

const STORAGE_KEY = "landscape_vista_locale";

function resolveInitialLocale(): "zh-CN" | "en-US" {
  if (typeof window === "undefined") return "zh-CN";
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === "zh-CN" || saved === "en-US") return saved;
  return window.navigator.language.toLowerCase().startsWith("en") ? "en-US" : "zh-CN";
}

export function setAppLocale(locale: "zh-CN" | "en-US"): void {
  void i18n.changeLanguage(locale);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, locale);
    document.documentElement.lang = locale;
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    "zh-CN": { translation: zhCN },
    "en-US": { translation: enUS },
  },
  lng: resolveInitialLocale(),
  fallbackLng: "zh-CN",
  interpolation: {
    escapeValue: false,
  },
});
