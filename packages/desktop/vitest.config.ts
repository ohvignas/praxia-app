import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "renderer") },
  },
  test: {
    include: ["tests/**/*.test.ts", "renderer/**/*.test.{ts,tsx}"],
    environmentMatchGlobs: [
      ["renderer/**/*.test.{ts,tsx}", "jsdom"],
      ["tests/**/*.test.ts", "node"],
    ],
    setupFiles: ["./renderer/__tests__/setup.ts"],
    testTimeout: 15_000,
  },
});
