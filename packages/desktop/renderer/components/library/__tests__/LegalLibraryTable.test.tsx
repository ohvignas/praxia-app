// Tableau de la bibliothèque : libellés de fraîcheur (seuil du registre, sans adjectif), ligne de synthèse unique,
// familles en lignes de section.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { LegalLibraryTable } from "../LegalLibraryTable";
import type { LegalApiHealthResult } from "../../../praxia-bridge.d";
import { RELEVE_PRODUCTION_25_11_2026 } from "../../../apercu/pont-simule";

const NOW = new Date("2026-11-25T12:00:00Z");

const HEALTH = {
  kind: "ok",
  checkedAt: NOW.toISOString(),
  latencyMs: 120,
  health: {
    ok: true,
    phase: "ready",
    baseVersion: "t",
    builtAt: null,
    sourceKind: "t",
    docCount: null,
    sources: RELEVE_PRODUCTION_25_11_2026.map((s) => ({ ...s })),
  },
} as LegalApiHealthResult;

afterEach(cleanup);

describe("LegalLibraryTable", () => {
  it("ligne de synthèse unique ; « 1 sans décompte » en infobulle sur le total", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const summary = screen.getByTestId("library-summary");
    expect(summary.textContent).toBe("13 bases · 1 879 148 documents · à jour au 24 nov. 2026");
    expect(within(summary).getByTitle("1 sans décompte").textContent).toBe("1 879 148 documents");
  });

  it("base à jour : « à jour · il y a 1 jour »", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const kali = screen.getByTestId("library-row-kali");
    expect(kali.getAttribute("data-freshness")).toBe("fresh");
    expect(kali.textContent).toContain("à jour · il y a 1 jour");
  });

  it("base en retard : âge sans adjectif, infobulle sur le seuil de 48 h, jamais « ancienne »", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const ta = screen.getByTestId("library-row-justice-admin-ta");
    expect(ta.getAttribute("data-freshness")).toBe("stale");
    const age = within(ta).getByTitle("Mise à jour plus ancienne que prévu pour cette base (attendue toutes les 48 h)");
    expect(age.textContent).toBe("il y a 8 jours");
    expect(screen.getByTestId("legal-library-table").textContent).not.toMatch(/ancienne/);
  });

  it("familles : intitulé en ligne de section au-dessus de ses bases", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const section = screen.getByRole("region", { name: "Jurisprudence administrative" });
    expect(section.firstElementChild?.tagName).toBe("H3");
    expect(section.firstElementChild?.textContent).toBe("Jurisprudence administrative");
    expect(within(section).getAllByRole("listitem")).toHaveLength(4);
  });

  it("en-têtes discrets : Base · Documents · Mise à jour", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const head = screen.getByTestId("library-columns");
    expect(Array.from(head.children).map((c) => c.textContent)).toEqual(["Base", "Documents", "Mise à jour"]);
  });

  it("colonne « Mise à jour » : date courte, puis pastille et âge à droite", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const ta = screen.getByTestId("library-row-justice-admin-ta");
    expect(within(ta).getByTestId("row-date").textContent).toBe("17 nov. 2026");
    expect(within(ta).getByTestId("row-age").textContent).toBe("il y a 8 jours");
  });

  it("base sans décompte ni date (JADE) : un seul « — » par colonne, infobulles explicites", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const jade = screen.getByTestId("library-row-jade");
    expect((jade.textContent ?? "").match(/—/g)).toHaveLength(2);
    expect(within(jade).getByTitle("décompte indisponible").textContent).toBe("—");
    expect(within(jade).getByTitle("date indisponible").textContent).toBe("—");
    expect(within(jade).queryByTestId("row-age")).toBeNull();
  });

  it("sigle : gris de texte secondaire (token muted-foreground), lisible en sombre", () => {
    render(<LegalLibraryTable health={HEALTH} now={NOW} />);
    const sigle = within(screen.getByTestId("library-row-kali")).getByText("KALI");
    expect(sigle.className).toMatch(/text-muted-foreground/);
    expect(sigle.className).not.toMatch(/\/\d+/);
  });
});
