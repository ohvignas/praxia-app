import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DraftFromTemplateDialog } from "../DraftFromTemplateDialog";

const TEMPLATES = [
  { id: "t1", name: "Courrier au client", kind: "courrier", body: "x", is_builtin: true, created_at: "x", updated_at: "x" },
  { id: "t2", name: "Mon modèle", kind: "acte", body: "y", is_builtin: false, created_at: "x", updated_at: "x" },
];

const listTemplates = vi.fn();
const fillTemplate = vi.fn();
const exportCaseDocx = vi.fn();
const downloadBlob = vi.fn();

vi.mock("@/lib/api/templates", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/templates")>();
  return {
    ...actual,
    listTemplates: (...a: unknown[]) => listTemplates(...a) as unknown,
    fillTemplate: (...a: unknown[]) => fillTemplate(...a) as unknown,
  };
});
vi.mock("@/lib/api/exports", () => ({
  exportCaseDocx: (...a: unknown[]) => exportCaseDocx(...a) as unknown,
}));
vi.mock("@/lib/download", () => ({
  downloadBlob: (...a: unknown[]) => downloadBlob(...a) as unknown,
}));

const writeText = vi.fn();

function renderDialog(open = true) {
  return render(<DraftFromTemplateDialog open={open} caseId="case-1" onClose={() => {}} />);
}

async function choose(name: string) {
  const select = await screen.findByLabelText("Modèle");
  const option = screen.getByRole("option", { name: new RegExp(name) }) as HTMLOptionElement;
  fireEvent.change(select, { target: { value: option.value } });
}

describe("DraftFromTemplateDialog", () => {
  beforeEach(() => {
    listTemplates.mockReset().mockResolvedValue({ data: TEMPLATES });
    fillTemplate.mockReset().mockResolvedValue({
      text: "Madame Durand,\n[à compléter : partie adverse]\nSalutations",
      missing: ["partie_adverse"],
    });
    exportCaseDocx.mockReset().mockResolvedValue({ blob: new Blob(["PK"]), filename: "Courrier.docx" });
    downloadBlob.mockReset();
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });
  afterEach(() => cleanup());

  it("fermé : rien n'est chargé", () => {
    renderDialog(false);
    expect(listTemplates).not.toHaveBeenCalled();
    expect(screen.queryByText("Rédiger depuis un modèle")).toBeNull();
  });

  it("avant le choix d'un modèle : pas de texte, « Copier » et « Exporter en Word » désactivés", async () => {
    renderDialog();
    await screen.findByLabelText("Modèle");
    expect(screen.queryByLabelText("Texte du document")).toBeNull();
    expect((screen.getByRole("button", { name: "Copier" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Exporter en Word" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("choisir un modèle : texte prérempli (de l'affaire) et liste « Champs à compléter » en français", async () => {
    renderDialog();
    await choose("Courrier au client");
    const textarea = (await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement;
    expect(textarea.value).toBe("Madame Durand,\n[à compléter : partie adverse]\nSalutations");
    expect(fillTemplate).toHaveBeenCalledWith("case-1", "t1");
    const section = screen.getByRole("region", { name: "Champs à compléter" });
    expect(section.textContent).toContain("Partie adverse");
    expect(section.textContent).not.toContain("partie_adverse");
  });

  it("un champ complété à la main sort de la liste ; la liste disparaît quand il n'en reste plus", async () => {
    renderDialog();
    await choose("Courrier au client");
    const textarea = (await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Madame Durand,\nSociété Alpha\nSalutations" } });
    expect(screen.queryByRole("region", { name: "Champs à compléter" })).toBeNull();
  });

  it("aucun champ manquant : pas de bloc « Champs à compléter »", async () => {
    fillTemplate.mockResolvedValue({ text: "Complet", missing: [] });
    renderDialog();
    await choose("Mon modèle");
    await screen.findByLabelText("Texte du document");
    expect(screen.queryByRole("region", { name: "Champs à compléter" })).toBeNull();
  });

  it("« Exporter en Word » envoie le texte ÉDITÉ (kind free, titre = nom du modèle) puis télécharge", async () => {
    renderDialog();
    await choose("Courrier au client");
    const textarea = (await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Bonjour\n\nPremière ligne\nSeconde ligne" } });
    fireEvent.click(screen.getByRole("button", { name: "Exporter en Word" }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(exportCaseDocx).toHaveBeenCalledWith("case-1", {
      kind: "free",
      // Les sauts de ligne simples sont conservés dans le Word (saut forcé), les paragraphes aussi.
      markdown: "Bonjour\n\nPremière ligne  \nSeconde ligne",
      title: "Courrier au client",
    });
    expect(downloadBlob.mock.calls[0]?.[1]).toBe("Courrier.docx");
  });

  it("export en échec → message en role=alert, rien n'est téléchargé", async () => {
    // Texte sans repère : l'export part sans demande de confirmation.
    fillTemplate.mockResolvedValue({ text: "Complet", missing: [] });
    exportCaseDocx.mockRejectedValue(new Error("boom"));
    renderDialog();
    await choose("Courrier au client");
    await screen.findByLabelText("Texte du document");
    fireEvent.click(screen.getByRole("button", { name: "Exporter en Word" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Le fichier Word n'a pas pu être créé. Réessayez.");
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("« Copier » copie le texte édité et annonce « Copié » (role=status)", async () => {
    renderDialog();
    await choose("Courrier au client");
    const textarea = (await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Texte final" } });
    fireEvent.click(screen.getByRole("button", { name: "Copier" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Copié"));
    expect(writeText).toHaveBeenCalledWith("Texte final");
    // Modifier le texte retire la confirmation : elle ne concerne plus le texte affiché.
    fireEvent.change(textarea, { target: { value: "Texte final modifié" } });
    expect(screen.queryByText("Copié")).toBeNull();
  });

  it("copie refusée → message en role=alert, pas de « Copié »", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderDialog();
    await choose("Courrier au client");
    await screen.findByLabelText("Texte du document");
    fireEvent.click(screen.getByRole("button", { name: "Copier" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Le texte n'a pas pu être copié.");
    expect(screen.queryByText("Copié")).toBeNull();
  });

  it("remplissage en échec → alerte, texte vide, actions désactivées", async () => {
    fillTemplate.mockRejectedValue(new Error("boom"));
    renderDialog();
    await choose("Courrier au client");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Le modèle n'a pas pu être rempli. Réessayez.");
    expect((screen.getByRole("button", { name: "Exporter en Word" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("changer de modèle remplace le texte ; une réponse tardive de l'ancien choix est ignorée", async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    fillTemplate
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce({ text: "Texte du second", missing: [] });
    renderDialog();
    await choose("Courrier au client");
    await choose("Mon modèle");
    expect(((await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement).value).toBe("Texte du second");
    resolveFirst({ text: "Texte périmé", missing: [] });
    await Promise.resolve();
    expect((screen.getByLabelText("Texte du document") as HTMLTextAreaElement).value).toBe("Texte du second");
  });

  it("liste des modèles indisponible → alerte", async () => {
    listTemplates.mockRejectedValue(new Error("boom"));
    renderDialog();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Les modèles n'ont pas pu être chargés. Réessayez dans un instant.");
  });

  it("n° 17 : texte retouché puis Échap → confirmation ; texte du modèle non retouché → ferme directement", async () => {
    const onClose = vi.fn();
    render(<DraftFromTemplateDialog open caseId="case-1" onClose={onClose} />);
    await choose("Courrier au client");
    const area = (await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement;
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.change(area, { target: { value: area.value + "\nAjout de l'avocat" } });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const ask = await screen.findByRole("alertdialog", { name: "Abandonner la saisie ?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Continuer la saisie" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(area.value).toContain("Ajout de l'avocat");
  });

  describe("lot 2-C : retouches protégées sans fausse alerte", () => {
    async function retouch() {
      fillTemplate.mockResolvedValue({ text: "Texte du modèle", missing: [] });
      const onClose = vi.fn();
      render(<DraftFromTemplateDialog open caseId="case-1" onClose={onClose} />);
      await choose("Courrier au client");
      const area = (await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement;
      fireEvent.change(area, { target: { value: "Texte du modèle\nAjout de l'avocat" } });
      return { onClose, area };
    }

    it("après « Copier », fermer ne redemande pas « Abandonner la saisie ? »", async () => {
      const { onClose } = await retouch();
      fireEvent.click(screen.getByRole("button", { name: "Copier" }));
      await screen.findByText("Copié");
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("après « Exporter en Word », fermer ne redemande pas ; retoucher encore → la question revient", async () => {
      const { onClose, area } = await retouch();
      fireEvent.click(screen.getByRole("button", { name: "Exporter en Word" }));
      await screen.findByText(/Courrier\.docx/);
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);
      fireEvent.change(area, { target: { value: area.value + " encore" } });
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      expect(await screen.findByRole("alertdialog", { name: "Abandonner la saisie ?" })).toBeTruthy();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("texte retouché puis changement de modèle : confirmation ; « Garder mon texte » ne touche à rien", async () => {
      const { area } = await retouch();
      fillTemplate.mockResolvedValue({ text: "Texte du second", missing: [] });
      await choose("Mon modèle");
      const ask = await screen.findByRole("alertdialog", { name: "Remplacer le texte retouché ?" });
      fireEvent.click(within(ask).getByRole("button", { name: "Garder mon texte" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(area.value).toBe("Texte du modèle\nAjout de l'avocat");
      expect((screen.getByLabelText("Modèle") as HTMLSelectElement).value).toBe("t1");
      expect(fillTemplate).toHaveBeenCalledTimes(1);
    });

    it("« Remplacer le texte » charge le nouveau modèle", async () => {
      await retouch();
      fillTemplate.mockResolvedValue({ text: "Texte du second", missing: [] });
      await choose("Mon modèle");
      const ask = await screen.findByRole("alertdialog", { name: "Remplacer le texte retouché ?" });
      fireEvent.click(within(ask).getByRole("button", { name: "Remplacer le texte" }));
      await waitFor(() =>
        expect((screen.getByLabelText("Texte du document") as HTMLTextAreaElement).value).toBe("Texte du second"),
      );
      expect((screen.getByLabelText("Modèle") as HTMLSelectElement).value).toBe("t2");
    });
  });

  describe("lot 2 : repères restants et confirmation de l'export", () => {
    it("des repères restent : l'export demande confirmation ; « Revenir au texte » n'exporte rien", async () => {
      renderDialog();
      await choose("Courrier au client");
      await screen.findByLabelText("Texte du document");
      fireEvent.click(screen.getByRole("button", { name: "Exporter en Word" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText("Des champs restent à compléter")).toBeTruthy();
      expect(dialog.textContent).toContain("1 repère « [à compléter : …] » figure encore dans le texte");
      fireEvent.click(within(dialog).getByRole("button", { name: "Revenir au texte" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(exportCaseDocx).not.toHaveBeenCalled();
    });

    it("« Exporter quand même » exporte le texte avec ses repères", async () => {
      renderDialog();
      await choose("Courrier au client");
      await screen.findByLabelText("Texte du document");
      fireEvent.click(screen.getByRole("button", { name: "Exporter en Word" }));
      const dialog = await screen.findByRole("alertdialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Exporter quand même" }));
      await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    });

    it("un repère tapé à la main est compté aussi ; plusieurs : accord au pluriel", async () => {
      renderDialog();
      await choose("Courrier au client");
      const textarea = (await screen.findByLabelText("Texte du document")) as HTMLTextAreaElement;
      fireEvent.change(textarea, { target: { value: "[à compléter : partie adverse] et [à compléter]" } });
      fireEvent.click(screen.getByRole("button", { name: "Exporter en Word" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(dialog.textContent).toContain("2 repères « [à compléter : …] » figurent encore dans le texte");
    });

    it("export réussi : confirmation « Fichier « Courrier.docx » créé. » (role=status)", async () => {
      fillTemplate.mockResolvedValue({ text: "Complet", missing: [] });
      renderDialog();
      await choose("Mon modèle");
      await screen.findByLabelText("Texte du document");
      fireEvent.click(screen.getByRole("button", { name: "Exporter en Word" }));
      await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
      expect(screen.getByRole("status").textContent).toBe("Fichier « Courrier.docx » créé.");
    });
  });
});
