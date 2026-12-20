import { describe, expect, it } from "vitest";
import { onboardingShortcutsShown } from "../onboarding-shortcuts";

// « Passer » et « Plus tard » : une seule règle, pour la vraie app comme pour l'aperçu `&prod=1`.
describe("onboardingShortcutsShown", () => {
  it("développement (vite dev, tests) : raccourcis affichés", () => {
    expect(onboardingShortcutsShown({ dev: true, apercuProd: false })).toBe(true);
  });

  it("aperçu `&prod=1` : rendu comme en production, sans raccourci", () => {
    expect(onboardingShortcutsShown({ dev: true, apercuProd: true })).toBe(false);
  });

  it("production (bundle de l'app) : jamais de raccourci, même avec le marqueur d'aperçu", () => {
    expect(onboardingShortcutsShown({ dev: false, apercuProd: false })).toBe(false);
    expect(onboardingShortcutsShown({ dev: false, apercuProd: true })).toBe(false);
  });
});
