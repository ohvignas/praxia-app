import { describe, it, expect } from "vitest";
import {
  computeBudget,
  isOverThreshold,
  effectiveNumCtx,
  RECALL_MARGIN,
} from "../../../src/api/v1/praxia/agent/compaction/conversation-budget.js";

describe("conversation-budget", () => {
  it("réserve les marges et calcule un seuil à 78% du budget conversation", () => {
    const b = computeBudget({ numCtx: 8192, systemTokens: 1500, sourcesTokens: 2500, summaryTokens: 0 });
    // 8192 - 1500(resp) - 1500(sys de base) ... mais on passe systemTokens RÉEL :
    expect(b.conversationBudget).toBeGreaterThan(0);
    expect(b.threshold).toBe(Math.floor(0.78 * b.conversationBudget));
    expect(b.hardCap).toBe(8192 - 1500);
  });

  it("plancher le budget à 1024 même si les marges dépassent num_ctx", () => {
    const b = computeBudget({ numCtx: 4096, systemTokens: 3000, sourcesTokens: 3000, summaryTokens: 500 });
    expect(b.conversationBudget).toBe(1024);
  });

  it("grande fenêtre : la conversation l'utilise presque entière, place de la réponse réservée", () => {
    const numCtx = 1_048_576;
    const b = computeBudget({ numCtx, systemTokens: 5000, sourcesTokens: 0, summaryTokens: 0 });
    expect(b.hardCap).toBe(numCtx - 32_768);
    // Estimation à 4 caractères par jeton : même à 3 caractères réels par jeton, tout tient avec la réponse.
    expect((b.conversationBudget * 4) / 3 + 5000).toBeLessThanOrEqual(b.hardCap);
    expect(b.conversationBudget).toBeGreaterThan(0.7 * numCtx);
  });

  it("fenêtres locales courantes : budgets inchangés", () => {
    for (const numCtx of [8192, 16_384, 32_768]) {
      const b = computeBudget({ numCtx, systemTokens: 0, sourcesTokens: 0, summaryTokens: 0 });
      expect(b).toMatchObject({ conversationBudget: numCtx - 5500, hardCap: numCtx - 1500 });
    }
  });

  it("un contexte plus grand ne donne jamais moins, y compris au passage de 65 536", () => {
    const budget = (numCtx: number) => computeBudget({ numCtx, systemTokens: 3000, sourcesTokens: 0, summaryTokens: 0 }).conversationBudget;
    let previous = 0;
    for (let n = 4_096; n <= 1_100_000; n += n < 120_000 ? 64 : 4_096) {
      expect(budget(n)).toBeGreaterThanOrEqual(previous);
      previous = budget(n);
    }
    expect(budget(65_537)).toBeGreaterThanOrEqual(budget(65_536));
    // Jusqu'à 65 536 : toute la place libre, sans l'abattement des grandes fenêtres.
    expect(budget(65_536)).toBe(65_536 - 2048 - 3000 - 2500);
    expect(budget(49_152)).toBe(49_152 - 1536 - 3000 - 2500);
  });

  it("isOverThreshold compare correctement", () => {
    expect(isOverThreshold(100, 80)).toBe(true);
    expect(isOverThreshold(50, 80)).toBe(false);
  });

  it("effectiveNumCtx lit l'env avec défaut 8192", () => {
    const prev = process.env.OLLAMA_NUM_CTX;
    delete process.env.OLLAMA_NUM_CTX;
    expect(effectiveNumCtx()).toBe(8192);
    process.env.OLLAMA_NUM_CTX = "16384";
    expect(effectiveNumCtx()).toBe(16384);
    if (prev === undefined) delete process.env.OLLAMA_NUM_CTX;
    else process.env.OLLAMA_NUM_CTX = prev;
  });

  it("expose une marge de rappel positive", () => {
    expect(RECALL_MARGIN).toBeGreaterThan(0);
  });
});
