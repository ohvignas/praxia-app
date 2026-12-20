import { describe, it, expect } from "vitest";
import { trimMessagesToHardCap } from "../../../src/api/v1/praxia/agent/compaction/step-budget.js";
import { estimateMessagesTokens } from "../../../src/api/v1/praxia/agent/compaction/token-estimate.js";
import { computeBudget } from "../../../src/api/v1/praxia/agent/compaction/conversation-budget.js";

// Genere un message dont le contenu fait approximativement `chars` caracteres.
function makeMsg(role: string, chars: number): { role: string; content: string } {
  return { role, content: "x".repeat(chars) };
}

describe("trimMessagesToHardCap", () => {
  it("(a) tableau vide -> null", () => {
    expect(trimMessagesToHardCap([], 8192)).toBeNull();
  });

  it("(b) petit ensemble sous le plafond dur -> null (aucun changement)", () => {
    const msgs = [makeMsg("system", 20), makeMsg("user", 30), makeMsg("assistant", 40)];
    // numCtx grand : le hardCap sera tres eleve, les messages ne depassent pas.
    expect(trimMessagesToHardCap(msgs, 8192)).toBeNull();
  });

  it("(c) ensemble largement au-dessus du plafond -> tableau tronque valide", () => {
    // On utilise un numCtx petit (2048) pour declencher le trim facilement.
    const numCtx = 2048;
    const { hardCap } = computeBudget({ numCtx, systemTokens: 0, sourcesTokens: 0, summaryTokens: 0 });

    // Deux messages systeme de tete + une longue suite user/assistant qui depasse.
    const sysA = makeMsg("system", 50);
    const sysB = makeMsg("system", 50);
    // Chaque message intermediaire : 600 chars ~ 150 tokens, on en met 15 = ~2250 tokens
    // ce qui depasse le hardCap de 2048.
    const middle = Array.from({ length: 15 }, (_, i) => makeMsg(i % 2 === 0 ? "user" : "assistant", 600));
    const lastMsg = makeMsg("user", 30);
    const msgs = [sysA, sysB, ...middle, lastMsg];

    const result = trimMessagesToHardCap(msgs, numCtx);
    expect(result).not.toBeNull();
    const trimmed = result!;

    // Doit conserver les messages systeme de tete.
    expect(trimmed[0]).toEqual(sysA);
    expect(trimmed[1]).toEqual(sysB);

    // Doit toujours conserver le DERNIER message original.
    expect(trimmed[trimmed.length - 1]).toEqual(lastMsg);

    // Le nombre de tokens du resultat doit respecter le hardCap.
    const flat = trimmed.map((m) => ({ role: String(m.role), content: typeof m.content === "string" ? m.content : JSON.stringify(m.content) }));
    expect(estimateMessagesTokens(flat)).toBeLessThanOrEqual(hardCap);

    // Le tableau tronque est plus court que l'original.
    expect(trimmed.length).toBeLessThan(msgs.length);
  });

  it("(d) les tokens du resultat sont strictement inferieurs a l'entree quand le trim a eu lieu", () => {
    const numCtx = 2048;

    const msgs = [
      makeMsg("system", 50),
      ...Array.from({ length: 10 }, () => makeMsg("user", 800)),
      makeMsg("user", 20),
    ];
    const flat = msgs.map((m) => ({ role: m.role, content: typeof m.content === "string" ? m.content : JSON.stringify(m.content) }));
    const originalTokens = estimateMessagesTokens(flat);

    const result = trimMessagesToHardCap(msgs, numCtx);
    // Si null, les messages ne depassaient pas : test inutile, forcer un cas qui trim.
    // Avec numCtx=2048 et 10 messages de 800 chars (~200 tokens chacun), on doit trimmer.
    expect(result).not.toBeNull();
    const trimmed = result!;
    const trimmedFlat = trimmed.map((m) => ({ role: String(m.role), content: typeof m.content === "string" ? m.content : JSON.stringify(m.content) }));
    expect(estimateMessagesTokens(trimmedFlat)).toBeLessThan(originalTokens);
  });
});
