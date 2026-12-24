import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import vistaPlugin from "./eslint-plugin-vista/index.mjs";

export default tseslint.config(
  {
    ignores: ["dist", "public", "public-mock", "node_modules"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      vista: vistaPlugin,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-explicit-any": "error",
      "vista/no-sparkles-icon": "error",
      "vista/no-native-title-tooltip": "error",
      "vista/no-em-dash-copy": "error",
    },
  },
  {
    files: ["src/features/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/**", "src/components/icons/**"],
    plugins: {
      vista: vistaPlugin,
    },
    rules: {
      "vista/no-untranslated-jsx-text": "error",
      "vista/no-ui-primitive-restyle": "error",
      "vista/no-raw-api-in-features": "error",
      "vista/no-raw-capability-render": "error",
    },
  },
  {
    files: ["src/features/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    rules: { "vista/no-raw-design-values": "error" },
  },
  {
    files: ["scripts/**/*.mjs", "eslint-plugin-vista/**/*.mjs"],
    languageOptions: {
      globals: globals.node,
    },
  },
);
