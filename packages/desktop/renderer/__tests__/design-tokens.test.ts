import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");

describe("tokens sémantiques", () => {
  it("tailwind expose les 4 tokens sémantiques", async () => {
    const cfg = (await import("../../tailwind.config.mjs")) as {
      default: { theme: { extend: { colors: Record<string, string> } } };
    };
    for (const t of ["success", "warning", "error", "info"]) {
      expect(cfg.default.theme.extend.colors[t]).toBe(`oklch(var(--${t}) / <alpha-value>)`);
    }
  });

  it("index.css définit chaque token en clair et en sombre", () => {
    const light: Record<string, string> = {
      success: "0.65 0.15 155",
      warning: "0.75 0.15 70",
      error: "0.6 0.22 25",
      info: "0.6 0.13 240",
    };
    const dark: Record<string, string> = {
      success: "0.765 0.177 163.223",
      warning: "0.828 0.189 84.429",
      error: "0.704 0.191 22.216",
      info: "0.707 0.165 254.624",
    };
    const root = /:root\s*{([^}]*)}/.exec(css)?.[1] ?? "";
    const darkBlock = /\.dark\s*{([^}]*)}/.exec(css)?.[1] ?? "";
    for (const t of Object.keys(light)) {
      expect(root).toContain(`--${t}: ${light[t]};`);
      expect(darkBlock).toContain(`--${t}: ${dark[t]};`);
    }
  });
});
