// Flat config ESLint v9 — racine du monorepo Praxia.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import security from "eslint-plugin-security";
import nounsanitized from "eslint-plugin-no-unsanitized";
import reactHooks from "eslint-plugin-react-hooks";
import prettierConfig from "eslint-config-prettier";
import globals from "globals";
import { createRequire } from "node:module";

// Plugin local « honnêteté runtime » (CommonJS) chargé depuis la config ESM.
const require = createRequire(import.meta.url);
const praxia = require("./eslint-rules/praxia.cjs");

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/dist-electron/**",
      "**/dist-runtime/**",
      "**/build/**",
      "**/coverage/**",
      "**/.turbo/**",
      "**/.next/**",
      // Prisma generated client + schema/seed/migrations (non-app artifacts,
      // not part of any tsconfig → typed-linting can't resolve them).
      "**/.prisma/**",
      "**/prisma/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    plugins: {
      security,
      "no-unsanitized": nounsanitized,
    },
    rules: {
      ...security.configs.recommended.rules,
      ...nounsanitized.configs.recommended.rules,
      // eslint-plugin-security heuristics OFF: high false-positive on a
      // local-first desktop app that legitimately reads/writes files with
      // computed paths + dynamic object access. The real security gates are
      // Semgrep (OWASP), Gitleaks (secrets) and OSV-Scanner (deps) in CI.
      "security/detect-non-literal-fs-filename": "off",
      "security/detect-object-injection": "off",
      "security/detect-possible-timing-attacks": "off",
      "security/detect-non-literal-require": "off",
      // Strict but pragmatic
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/consistent-type-imports": "warn",
    },
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // JS/MJS/CJS (configs, scripts, seeds) ne sont pas dans un tsconfig :
    // les règles typées ne peuvent pas charger le type-info. On les désactive
    // pour ces fichiers (sinon échec au chargement de la règle).
    files: ["**/*.{js,mjs,cjs}"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      // `node` pour les scripts/configs ; `browser` car le renderer Electron
      // contient du JS (renderer/api.js) qui utilise `window`.
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    // Desktop (electron + renderer) : on ACTIVE le lint (jamais fait avant).
    // Les règles sécu/correction restent bloquantes ; le bruit stylistique typé
    // passe en `warn` (ratchet) pour ne pas exiger une réécriture massive d'un
    // code jamais linté. À durcir progressivement.
    files: ["packages/desktop/electron/**/*.{ts,tsx}", "packages/desktop/renderer/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      "@typescript-eslint/no-unnecessary-type-assertion": "warn",
      "@typescript-eslint/no-base-to-string": "warn",
      "@typescript-eslint/no-misused-promises": "warn",
      "@typescript-eslint/require-await": "warn",
      "@typescript-eslint/unbound-method": "warn",
      "@typescript-eslint/no-unsafe-assignment": "warn",
      "@typescript-eslint/no-unsafe-return": "warn",
      "@typescript-eslint/no-unsafe-argument": "warn",
      "@typescript-eslint/no-unsafe-member-access": "warn",
      "@typescript-eslint/no-unsafe-call": "warn",
      // `require()` paresseux d'`electron` (importabilité en test) + require du
      // bundle validateur : intentionnel, pas un smell. Warn, pas bloquant.
      "@typescript-eslint/no-require-imports": "warn",
      "@typescript-eslint/no-floating-promises": "warn",
      "@typescript-eslint/no-empty-object-type": "warn",
      "no-empty": "warn",
      // sécurité : on GARDE en erreur (bloquant) — c'est le but de l'activation.
      "@typescript-eslint/no-implied-eval": "error",
      "security/detect-unsafe-regex": "error",
    },
  },
  {
    // Renderer React : règles des Hooks. `rules-of-hooks` est une garantie de
    // correction (un Hook appelé conditionnellement / dans une boucle / après un
    // early-return casse l'ordre des Hooks au runtime) → bloquant. `exhaustive-deps`
    // reste un avertissement (les 4 `// eslint-disable-next-line` existants
    // ciblent désormais la vraie règle).
    files: ["packages/desktop/renderer/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    // « Honnêteté runtime » — règles maison qui attrapent les erreurs récurrentes
    // des agents IA (cf. docs/STATE.md) : handler JSX vide (= bouton mort) et
    // import d'une fixture/mock dans du code servi à l'utilisateur.
    // Scopé au renderer SAUF les tests : un `() => {}` passé en prop dans un test
    // est un stub légitime, pas de l'UI morte. Sévérité `warn` (jamais `error`)
    // pour ne JAMAIS casser la CI — c'est un filet, pas un portier.
    files: ["packages/desktop/renderer/**/*.{ts,tsx}"],
    ignores: [
      "packages/desktop/renderer/**/__tests__/**",
      "packages/desktop/renderer/**/*.test.{ts,tsx}",
    ],
    plugins: {
      praxia,
    },
    rules: {
      "praxia/no-empty-jsx-handler": "warn",
      "praxia/no-runtime-fixture-import": "warn",
    },
  },
  {
    // Fichiers de test desktop : `any` légitime (mocks, fixtures).
    files: ["packages/desktop/**/*.test.{ts,tsx}", "packages/desktop/**/__tests__/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "security/detect-non-literal-regexp": "off",
    },
  },
  prettierConfig, // disable conflicting style rules — Prettier reigns
];
