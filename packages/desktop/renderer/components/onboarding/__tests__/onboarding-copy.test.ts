import { describe, it, expect } from "vitest";
import { STORAGE_COPY } from "../onboarding-copy";

describe("libellés de l'espace requis", () => {
  it("la base est présentée comme une réserve (≈ 1 Go réservé, la base réelle est bien plus petite)", () => {
    expect(STORAGE_COPY.items.base).toBe("Base et pièces (réserve)");
  });
});

describe("mode essai (spec #643 §7.1, mot pour mot)", () => {
  it("texte sous le bouton désactivé", () => {
    expect(STORAGE_COPY.trialLocked).toBe(
      "Mode essai : les données restent dans la copie d'essai. L'emplacement ne peut pas être changé.",
    );
  });
});
