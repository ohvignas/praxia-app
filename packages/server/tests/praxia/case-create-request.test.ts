import { describe, expect, it } from "vitest";

import { CaseCreateRequest } from "../../src/api/v1/praxia/types.js";

describe("CaseCreateRequest — payload dialog Nouvelle affaire", () => {
  it("accepte le payload exact du dialog (réf auto + client seed slug)", () => {
    const parsed = CaseCreateRequest.safeParse({
      reference: "AFF-2026-0001",
      client_name: "Société Bernard SARL",
      client_id: "seed-client-bernard",
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.client_id).toBe("seed-client-bernard");
    expect(parsed.data.matter).toBe("");
  });

  it("accepte rôle, partie adverse et juridiction ; refuse un rôle inconnu et plus de 255 caractères", () => {
    const ok = CaseCreateRequest.safeParse({
      reference: "R", client_name: "C", client_role: "demandeur",
      opposing_party: "Adv", court: "Conseil de prud'hommes de Lyon",
    });
    expect(ok.success).toBe(true);
    expect(CaseCreateRequest.safeParse({ reference: "R", client_name: "C", client_role: "tiers" }).success).toBe(false);
    expect(CaseCreateRequest.safeParse({ reference: "R", client_name: "C", court: "x".repeat(256) }).success).toBe(false);
  });
});
