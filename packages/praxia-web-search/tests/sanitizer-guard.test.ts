import { describe, expect, it } from "vitest";

import {
  WebSearchBlockedError,
  assertNoPii,
  checkPii,
  sanitizePrompt,
  type PromptSanitizerLlm,
} from "../src/index.js";

describe("sanitizePrompt — sans LLM (redaction seule)", () => {
  it("redacts PII et renvoie le texte avec tokens", async () => {
    const r = await sanitizePrompt(
      "Jurisprudence sur le dossier de contact@cabinet.fr (SIRET 73282932000074)",
    );
    expect(r.piiCount).toBeGreaterThanOrEqual(2);
    expect(r.reformulated).toBe(false);
    expect(r.sanitized).toContain("[email 1]");
    expect(r.sanitized).toContain("[siret 1]");
  });

  it("passe inchangé un prompt sans PII", async () => {
    const r = await sanitizePrompt("Jurisprudence sur les clauses léonines");
    expect(r.piiCount).toBe(0);
    expect(r.sanitized).toBe("Jurisprudence sur les clauses léonines");
  });
});

describe("sanitizePrompt — avec LLM injecté", () => {
  it("appelle rewrite() après redaction et retourne le résultat", async () => {
    let received = "";
    const llm: PromptSanitizerLlm = {
      rewrite: (p) => {
        received = p;
        return Promise.resolve("Question reformulée générique");
      },
    };
    const r = await sanitizePrompt("Contact a@b.io", llm);
    expect(received).toContain("[email 1]");
    expect(r.sanitized).toBe("Question reformulée générique");
    expect(r.reformulated).toBe(true);
  });

  it("fallback sur redacted brut si le LLM throw", async () => {
    const llm: PromptSanitizerLlm = {
      rewrite: () => Promise.reject(new Error("LLM down")),
    };
    const r = await sanitizePrompt("a@b.io test", llm);
    expect(r.reformulated).toBe(false);
    expect(r.sanitized).toContain("[email 1]");
  });
});

describe("assertNoPii / checkPii", () => {
  it("assertNoPii passe quand le texte est propre", () => {
    expect(() => assertNoPii("question générique")).not.toThrow();
  });

  it("assertNoPii bloque si PII résiduelle (defense-in-depth après sanitize)", () => {
    expect(() => assertNoPii("résiduel a@b.io")).toThrow(WebSearchBlockedError);
  });

  it("checkPii retourne ok=false + liste des entités", () => {
    const r = checkPii("résiduel test@example.com");
    expect(r.ok).toBe(false);
    expect(r.pii.some((e) => e.type === "email")).toBe(true);
  });
});
