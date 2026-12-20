import { describe, it, expect } from "vitest";
import { splitWindow } from "../../../src/api/v1/praxia/agent/compaction/conversation-window.js";

const msg = (role: string, n: number) => ({ role, content: "x".repeat(n) });

describe("splitWindow", () => {
  it("liste vide -> tout vide", () => {
    expect(splitWindow({ messages: [], budget: 100 })).toEqual({ live: [], toCompact: [] });
  });

  it("tout tient dans le budget -> tout en live", () => {
    const ms = [msg("user", 4), msg("assistant", 4)];
    const r = splitWindow({ messages: ms, budget: 10_000 });
    expect(r.live).toEqual(ms);
    expect(r.toCompact).toEqual([]);
  });

  it("garde les RÉCENTS en live et pousse les VIEUX dans toCompact", () => {
    const ms = [msg("user", 4000), msg("assistant", 4000), msg("user", 8), msg("assistant", 8)];
    const r = splitWindow({ messages: ms, budget: 50 }); // ~50 tokens
    expect(r.live.length).toBeGreaterThanOrEqual(1);
    expect(r.live[r.live.length - 1]).toEqual(ms[ms.length - 1]);
    expect(r.toCompact[0]).toEqual(ms[0]); // le plus vieux compacté
    expect(r.live.length + r.toCompact.length).toBe(ms.length);
  });

  it("ne produit jamais une fenêtre vlive vide (garde au moins le dernier)", () => {
    const ms = [msg("user", 100000)];
    const r = splitWindow({ messages: ms, budget: 1 });
    expect(r.live).toEqual([ms[0]]);
    expect(r.toCompact).toEqual([]);
  });

  it("préserve l'ordre chronologique dans chaque moitié", () => {
    const ms = [msg("user", 30), msg("assistant", 30), msg("user", 30), msg("assistant", 30)];
    const r = splitWindow({ messages: ms, budget: 40 });
    const recombined = [...r.toCompact, ...r.live];
    expect(recombined).toEqual(ms);
  });
});
