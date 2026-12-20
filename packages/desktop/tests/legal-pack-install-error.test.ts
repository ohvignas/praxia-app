import { describe, expect, it } from "vitest";

import { legalPackInstallErrorMessage } from "../electron/legal-pack-install-error";

describe("legalPackInstallErrorMessage", () => {
  it("échec quelconque : une phrase lisible, jamais la cause brute", () => {
    const text = legalPackInstallErrorMessage("ENOENT: no such file or directory, open '/Users/x/pack.tar'");
    expect(text).toBe("L'installation de la bibliothèque juridique a échoué. Relancez l'installation.");
    expect(text).not.toMatch(/ENOENT|\/Users\//);
  });

  it("espace disque insuffisant : les Go du refus restent, avec la marche à suivre", () => {
    expect(legalPackInstallErrorMessage("insufficient_disk: 30 Go nécessaires, 12 Go libres")).toBe(
      "Espace disque insuffisant — 30 Go nécessaires, 12 Go libres. Libérez de l'espace puis relancez l'installation.",
    );
  });
});
