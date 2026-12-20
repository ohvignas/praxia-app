import { describe, it, expect } from "vitest";
import { buildTitlePrompt, fallbackTitle, sanitizeTitle } from "../../../src/api/v1/praxia/agent-threads/title";

describe("title", () => {
  it("construit un prompt depuis le 1er échange", () => {
    const p = buildTitlePrompt([{ role: "user", text: "Quel délai pour faire appel d'un jugement civil ?" }]);
    expect(p).toContain("appel");
    expect(p.toLowerCase()).toContain("titre");
  });
  it("nettoie et borne le titre du modèle", () => {
    expect(sanitizeTitle('  "Délai d\'appel civil"\n')).toBe("Délai d'appel civil");
    expect(sanitizeTitle("x".repeat(120)).length).toBeLessThanOrEqual(60);
    expect(sanitizeTitle("")).toBe("Nouvelle conversation");
  });
  it("n'utilise que le premier tour utilisateur", () => {
    const p = buildTitlePrompt([
      { role: "user", text: "Quel délai pour contester ?" },
      { role: "assistant", text: "Conseil de prud'hommes de Lyon…" },
    ]);
    expect(p).toContain("Quel délai pour contester ?");
    expect(p).not.toContain("Lyon");
  });
  it("fallbackTitle : 60 caractères max, coupe au mot, une seule ligne", () => {
    const t = fallbackTitle("Quel est le délai de prescription pour contester le licenciement de Mme Durand ?");
    expect(t.length).toBeLessThanOrEqual(60);
    expect(t.startsWith("Quel est le délai")).toBe(true);
    const full = "Quel est le délai de prescription pour contester le licenciement de Mme Durand ?";
    expect(full.startsWith(t)).toBe(true);
    expect(full[t.length]).toBe(" ");
    expect(fallbackTitle("Bonjour\n\n  maître  ")).toBe("Bonjour maître");
    expect(fallbackTitle("   ")).toBe("Nouvelle conversation");
  });
  it("sanitizeTitle accepte « Nouvelle conversation » tel quel", () => {
    expect(sanitizeTitle("Nouvelle conversation")).toBe("Nouvelle conversation");
  });
});
