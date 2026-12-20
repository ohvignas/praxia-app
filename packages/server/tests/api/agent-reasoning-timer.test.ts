import { describe, it, expect } from "vitest";
import { createReasoningTimer } from "../../src/api/v1/praxia/agent/route.js";

describe("createReasoningTimer", () => {
  it("mesure un bloc de réflexion unique (1er reasoning-delta → 1er text-delta)", () => {
    let t = 0;
    const timer = createReasoningTimer(() => t);
    t = 1000;
    timer.observe("reasoning-delta");
    t = 1200;
    timer.observe("reasoning-delta");
    t = 7000;
    timer.observe("text-delta");
    expect(timer.finalize()).toBe(6000);
  });

  it("somme plusieurs blocs de réflexion et exclut le temps d'exécution d'outil", () => {
    let t = 0;
    const timer = createReasoningTimer(() => t);
    t = 0;
    timer.observe("reasoning-delta"); // ouvre bloc 1
    t = 2000;
    timer.observe("tool-input-start"); // ferme bloc 1 = 2000 ms
    t = 5000;
    timer.observe("tool-result"); // temps outil → ignoré
    t = 5000;
    timer.observe("reasoning-delta"); // ouvre bloc 2
    t = 8000;
    timer.observe("text-delta"); // ferme bloc 2 = 3000 ms
    expect(timer.finalize()).toBe(5000);
  });

  it("aucune réflexion → 0", () => {
    const timer = createReasoningTimer(() => 42);
    timer.observe("text-delta");
    expect(timer.finalize()).toBe(0);
  });

  it("réflexion encore ouverte à finalize() (réponse vide après) → close au temps final", () => {
    let t = 0;
    const timer = createReasoningTimer(() => t);
    t = 1000;
    timer.observe("reasoning-delta");
    t = 4000;
    expect(timer.finalize()).toBe(3000);
  });

  it("finalize() est idempotent (ne recompte pas)", () => {
    let t = 0;
    const timer = createReasoningTimer(() => t);
    t = 0;
    timer.observe("reasoning-delta");
    t = 3000;
    timer.observe("text-delta");
    expect(timer.finalize()).toBe(3000);
    t = 9000;
    expect(timer.finalize()).toBe(3000);
  });
});
