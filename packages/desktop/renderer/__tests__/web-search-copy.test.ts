import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// H3 (audit sécurité 2026-11) : le masquage de la requête de recherche web est partiel
// (motifs : e-mails, téléphones, numéros). Les noms de personnes et de sociétés ne sont
// pas détectés : l'écran ne doit pas promettre une requête « anonymisée ».
describe("Réglages › Recherche web : texte honnête sur le masquage", () => {
  const source = readFileSync(resolve(__dirname, "../routes/settings/WebSearchSection.tsx"), "utf8");

  it("ne promet plus une requête anonymisée", () => {
    expect(source).not.toMatch(/anonymis/i);
  });

  it("dit ce qui est masqué et que les noms peuvent partir", () => {
    expect(source).toMatch(/e-mails, numéros de téléphone/);
    expect(source).toMatch(/noms de personnes ou de sociétés/);
  });
});

describe("Outil recherche web : libellé du compteur de masquage", () => {
  const source = readFileSync(
    resolve(__dirname, "../components/assistant-ui/tools/WebSearchToolUI.tsx"),
    "utf8",
  );

  it("ne dit plus « PII retirées » (un 0 se lirait comme « requête propre »)", () => {
    expect(source).not.toMatch(/PII retirées/);
  });

  it("dit ce qui est compté : éléments masqués par motifs", () => {
    expect(source).toMatch(/Éléments masqués : \{result\.piiRemoved\} \(e-mails, téléphones, numéros\)/);
  });
});

