import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Tests d'intégration réels (SQLCipher hexrekey + FTS5 sur disque) : sous la
    // charge de `turbo run test` (tous les packages en parallèle sur un runner CI à
    // 4 vCPU), le défaut de 5 s expirait (CI 2026-09-07 : legal-search tiering).
    testTimeout: 30_000,
  },
});
