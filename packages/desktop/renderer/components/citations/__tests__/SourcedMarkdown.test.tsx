import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useReportGeneration } from "@/lib/generation-activity";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { PraxiaSource } from "@/lib/api/chat";
import { SourcedMarkdown } from "../SourcedMarkdown";

afterEach(cleanup);

function renderMd(text: string) {
  return render(
    <MemoryRouter>
      <SourcedMarkdown text={text} sources={[]} caseId="c1" />
    </MemoryRouter>,
  );
}

describe("SourcedMarkdown", () => {
  it("pendant le flux, un gras pas encore fermé n'affiche pas ses étoiles", () => {
    const { container } = renderMd("**I. RAPPEL DES FAITS");
    expect(container.textContent).toBe("I. RAPPEL DES FAITS");
  });

  it("un appel d'outil écrit en texte par le modèle est retiré", () => {
    const { container } = renderMd("Voir la pièce. [appel chercher_dans_ce_dossier]");
    expect(container.textContent).not.toContain("chercher_dans_ce_dossier");
  });

  it("listes à puces et titres mis en forme comme dans le lecteur de pièces", () => {
    const { container } = renderMd("## Discussion\n\n- premier moyen\n- second moyen\n\n1. un\n2. deux");
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("[&_ul]:list-disc");
    expect(root.className).toContain("[&_ol]:list-decimal");
    expect(root.className).toContain("[&_h2]:font-semibold");
    expect(container.querySelectorAll("li")).toHaveLength(4);
  });

  describe("références d'articles : « Ouvrir l'article »", () => {
    function Where() {
      const loc = useLocation();
      return <p data-testid="where">{loc.pathname + loc.search}</p>;
    }
    function renderWithSources(text: string, sources: PraxiaSource[] = []) {
      return render(
        <MemoryRouter initialEntries={["/cases/c1"]}>
          <Routes>
            <Route path="*" element={<><SourcedMarkdown text={text} sources={sources} caseId="c1" /><Where /></>} />
          </Routes>
        </MemoryRouter>,
      );
    }

    it("« Code du travail, art. L1235-3 » dans le texte : bouton qui ouvre l'article dans la bibliothèque", () => {
      renderWithSources("Le barème figure au Code du travail, art. L1235-3.");
      expect(screen.getByText(/Code du travail, art\. L1235-3/)).toBeTruthy();
      const button = screen.getByRole("button", { name: "Ouvrir l'article « Code du travail, art. L1235-3 » dans la bibliothèque" });
      fireEvent.click(button);
      expect(screen.getByTestId("where").textContent).toBe(
        `/library?article=${encodeURIComponent("article L1235-3 du Code du travail")}`,
      );
    });

    it("source juridique [1] : bouton « Ouvrir l'article » vers sa référence", () => {
      renderWithSources("Le congé doit être motivé [1].", [
        { n: 1, type: "legal", label: "Code de commerce · Article L145-9", snippet: "", score: 1 },
      ]);
      fireEvent.click(
        screen.getByRole("button", { name: "Ouvrir l'article « Code de commerce · Article L145-9 » dans la bibliothèque" }),
      );
      expect(screen.getByTestId("where").textContent).toBe(
        `/library?article=${encodeURIComponent("article L145-9 du Code de commerce")}`,
      );
    });

    it("phrases avec un nom et sans référence lisible : aucun bouton", () => {
      renderWithSources(
        "Le Code du travail protège Monsieur Durand contre ce licenciement article L1235-3. Puis l'emploi du salarié Martin art. L1235-3.",
      );
      expect(screen.queryByRole("button", { name: /Ouvrir l'article/ })).toBeNull();
    });

    it("lien `praxia-article:` écrit à la main dans la réponse : rendu en texte s'il ne se lit pas", () => {
      renderWithSources("Voir [ici](praxia-article:Monsieur%20Durand%20licenci%C3%A9) pour le détail.");
      expect(screen.queryByRole("button", { name: /Ouvrir l'article/ })).toBeNull();
      expect(screen.getByText(/ici/)).toBeTruthy();
    });

    it("lien `praxia-article:` forgé autour d'une vraie référence : texte seul", () => {
      renderWithSources("Voir [x](praxia-article:Monsieur%20Durand%2C%20Code%20du%20travail%2C%20art.%20L1235-3).");
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getByText(/x/)).toBeTruthy();
    });

    it("code en gras « **Code du travail**, art. L1235-3 » : bouton", () => {
      renderWithSources("Voir **Code du travail**, art. L1235-3 pour le barème.");
      fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
      expect(screen.getByTestId("where").textContent).toBe(
        `/library?article=${encodeURIComponent("article L1235-3 du Code du travail")}`,
      );
    });

    it("plage d'articles : ouvre le premier et le dit", () => {
      renderWithSources("Voir Code du travail, art. L1235-3 à L1235-5.");
      const button = screen.getByRole("button", { name: "Ouvrir le premier article de « Code du travail, art. L1235-3 » dans la bibliothèque" });
      expect(button.textContent).toContain("Ouvrir le premier article");
      fireEvent.click(button);
      expect(screen.getByTestId("where").textContent).toBe(
        `/library?article=${encodeURIComponent("article L1235-3 du Code du travail")}`,
      );
    });

    it("source juridique de type décision : pas de bouton « Ouvrir l'article »", () => {
      renderWithSources("La Cour l'a jugé [1].", [
        { n: 1, type: "legal", label: "Cass. soc., 12 mars 2020, n° 18-21.000", snippet: "", score: 1 },
      ]);
      expect(screen.queryByRole("button", { name: /Ouvrir l'article/ })).toBeNull();
    });

    it.each([
      "Voir Code civil, art. 1382 ancien.",
      "Voir l'ancien article 1382 du Code civil.",
      "Voir **Code civil**, art. 1382 ancien.",
    ])("texte ancien « %s » : aucun bouton, et une mention le dit", (text) => {
      renderWithSources(text);
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getByText("(texte ancien, non ouvert)")).toBeTruthy();
    });

    it.each([
      ["Code civil, art. 1382 (désormais 1240).", "(version à vérifier, non ouvert)"],
      ["Voir l'article L1235-3 du Code du travail, dans sa rédaction issue de la loi n° 2018-217.", "(version à vérifier, non ouvert)"],
      ["## Textes abrogés\n\n- Code civil, art. 1382", "(version à vérifier, non ouvert)"],
      ["Avant la réforme :\n\n- Code civil, art. 1382", "(version à vérifier, non ouvert)"],
      ["| Ancien texte | Objet |\n|---|---|\n| Code civil, art. 1382 | faute |", "(version à vérifier, non ouvert)"],
      ["| Texte | État |\n|---|---|\n| Code civil, art. 1382 | abrogé |", "(version à vérifier, non ouvert)"],
      ["Voir l'article 1382 du Code civil belge.", "(référence à vérifier, non ouvert)"],
      ["Voir Code civil, art. 1231·1.", "(référence à vérifier, non ouvert)"],
      ["Voir Code civil, art. 1231  \n-1.", "(référence à vérifier, non ouvert)"],
    ])("« %s » : aucun bouton, et la mention « %s »", (text, mention) => {
      renderWithSources(text);
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getByText(mention)).toBeTruthy();
    });

    it("un titre ne vaut que pour sa section", () => {
      renderWithSources("## Textes abrogés\n\n- Code civil, art. 1382\n\n## Textes utiles\n\n- Code civil, art. 1240");
      expect(screen.getAllByRole("button", { name: /Ouvrir/ })).toHaveLength(1);
      expect(screen.getByRole("button", { name: /art\. 1240/ })).toBeTruthy();
    });

    it("source d'une réponse dans une version passée : mention, pas de bouton", () => {
      renderWithSources("Le délai court [1].", [
        { n: 1, type: "legal", label: "Code civil, art. 1382 (modifié le 2016-10-01)", snippet: "", score: 1 },
      ]);
      expect(screen.queryByRole("button", { name: /Ouvrir/ })).toBeNull();
      expect(screen.getByText("(version à vérifier, non ouvert)")).toBeTruthy();
    });

    it.each([
      "Voir Code civil, art. 1382 *ancien*.",
      "Voir **Code civil, art. 1382** ancien.",
      "Voir l'*ancien* article 1382 du Code civil, art. 1382 *ancien*.",
      "Voir ancien **Code du travail**, art. L122-4.",
      "Voir Code civil, art. 1231**-1**.",
      "Voir Code général des impôts, art. 235 ter *ZCA*.",
      "Selon Code du travail, art. L1235-3 M. **Durand** gagne.",
    ])("la suite de la référence est dans une autre mise en forme « %s » : aucun bouton", (text) => {
      renderWithSources(text);
      expect(screen.queryByRole("button")).toBeNull();
    });

    describe("pendant une rédaction en cours", () => {
      function Generating() {
        useReportGeneration(true);
        return null;
      }
      function renderWhileGenerating(text: string) {
        return render(
          <MemoryRouter initialEntries={["/cases/c1"]}>
            <Routes>
              <Route path="*" element={<><Generating /><SourcedMarkdown text={text} sources={[]} caseId="c1" /><Where /></>} />
            </Routes>
          </MemoryRouter>,
        );
      }

      it("« Ouvrir l'article » demande confirmation ; « Rester » ne quitte pas la page", async () => {
        renderWhileGenerating("Voir Code du travail, art. L1235-3.");
        fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog.textContent).toContain("rédaction en cours sera interrompue");
        fireEvent.click(screen.getByRole("button", { name: "Rester" }));
        expect(screen.getByTestId("where").textContent).toBe("/cases/c1");
      });

      it("confirmation acceptée : l'article s'ouvre", async () => {
        renderWhileGenerating("Voir Code du travail, art. L1235-3.");
        fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
        await screen.findByRole("alertdialog");
        fireEvent.click(screen.getByRole("button", { name: "Ouvrir quand même" }));
        await waitFor(() =>
          expect(screen.getByTestId("where").textContent).toBe(`/library?article=${encodeURIComponent("article L1235-3 du Code du travail")}`),
        );
      });
    });

    it("référence à cheval sur deux mises en forme : le texte affiché reste le même", () => {
      const { container } = renderMd("Voir Code civil, art. **1240** pour la suite.");
      expect(container.textContent).toBe("Voir Code civil, art. 1240 pour la suite.");
    });

    it("pas de bouton pour un texte sans référence d'article", () => {
      renderWithSources("Aucune référence ici.");
      expect(screen.queryByRole("button", { name: /Ouvrir l'article/ })).toBeNull();
    });
  });
});
