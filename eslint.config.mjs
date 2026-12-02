import js from "@eslint/js";
const globals = {
  window: "readonly", document: "readonly", location: "readonly", history: "readonly", navigator: "readonly",
  localStorage: "readonly", sessionStorage: "readonly", fetch: "readonly", URL: "readonly", URLSearchParams: "readonly",
  Request: "readonly", Response: "readonly", Headers: "readonly", AbortController: "readonly", Blob: "readonly",
  setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly", clearInterval: "readonly",
  requestAnimationFrame: "readonly", cancelAnimationFrame: "readonly", matchMedia: "readonly", console: "readonly",
  Node: "readonly", Element: "readonly", HTMLElement: "readonly", SVGElement: "readonly", PopStateEvent: "readonly",
  CustomEvent: "readonly", Event: "readonly", FormData: "readonly", DOMParser: "readonly", YT: "readonly",
  crypto: "readonly", btoa: "readonly", atob: "readonly", TextEncoder: "readonly", TextDecoder: "readonly",
  performance: "readonly", process: "readonly", structuredClone: "readonly", queueMicrotask: "readonly",
  getComputedStyle: "readonly", IntersectionObserver: "readonly", ResizeObserver: "readonly", Audio: "readonly",
  HTMLMediaElement: "readonly", CSS: "readonly", reportError: "readonly"
};
export default [
  js.configs.recommended,
  { files: ["src/**/*.js"], languageOptions: { ecmaVersion: 2024, sourceType: "module", globals },
    rules: { "no-undef": "error", "no-unused-vars": ["warn", { args: "none", varsIgnorePattern: "^_", caughtErrors: "none" }], "no-empty": ["warn", { allowEmptyCatch: true }] } },
  { files: ["functions/**/*.js"], languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals, Request: "readonly", Response: "readonly", Headers: "readonly", crypto: "readonly", btoa: "readonly", atob: "readonly", TextEncoder: "readonly", URL: "readonly", URLSearchParams: "readonly", fetch: "readonly", console: "readonly", setTimeout: "readonly", Buffer: "readonly" } },
    rules: { "no-undef": "error", "no-unused-vars": ["warn", { args: "none", varsIgnorePattern: "^_", caughtErrors: "none" }], "no-empty": ["warn", { allowEmptyCatch: true }] } },
  { files: ["tests/**/*.js", "scripts/**/*.mjs"], languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals, process: "readonly", console: "readonly", URL: "readonly", Buffer: "readonly" } },
    rules: { "no-undef": "error", "no-unused-vars": "off", "no-empty": ["warn", { allowEmptyCatch: true }] } }
];
