import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { Check, Clock } from "lucide-react";
import { PiecesTable } from "../PiecesTable";
import type { PieceFixture } from "@/lib/fixtures/case-pieces";

afterEach(() => cleanup());

const piece = (over: Partial<PieceFixture>): PieceFixture => ({
  docId: "d1",
  name: "contrat.pdf",
  type: "PDF",
  volume: "1.2 Mo",
  category: { tone: "success", icon: Check, label: "Prête" },
  indexedAt: "hier",
  status: "indexed",
  ...over,
});

function renderTable(pieces: PieceFixture[], extra: Partial<Parameters<typeof PiecesTable>[0]> = {}) {
  return render(
    <MemoryRouter>
      <PiecesTable pieces={pieces} caseId="c1" {...extra} />
    </MemoryRouter>,
  );
}

describe("PiecesTable — statuts en français simple", () => {
  it.each([
    ["queued", "En attente…"],
    ["converting", "Lecture du fichier…"],
    ["chunking", "Préparation pour l'assistant…"],
    ["indexing", "Préparation pour l'assistant…"],
  ] as const)("statut %s : « %s »", (status, label) => {
    renderTable([
      piece({ status, category: { tone: "info", icon: Clock, label: "En cours" }, createdAt: new Date().toISOString() }),
    ]);
    expect(screen.getByText(label)).toBeTruthy();
  });

  it("la colonne s'appelle « Prête depuis » et plus « Indexé »", () => {
    renderTable([piece({})]);
    expect(screen.getByText("Prête depuis")).toBeTruthy();
    expect(screen.queryByText("Indexé")).toBeNull();
    expect(screen.getByText("hier")).toBeTruthy();
  });
});

describe("PiecesTable — numérotation et intitulés", () => {
  const three = () => [
    piece({ docId: "a", name: "a.pdf", pieceNumber: 1, pieceLabel: "Bail" }),
    piece({ docId: "b", name: "b.pdf", pieceNumber: 2, pieceLabel: "Quittance" }),
    piece({ docId: "c", name: "c.pdf", pieceNumber: 3, pieceLabel: "Mise en demeure" }),
  ];

  it("affiche la colonne « N° » avec le numéro de chaque pièce et l'intitulé", () => {
    renderTable(three());
    expect(screen.getByText("N°")).toBeTruthy();
    expect(screen.getByText("Mise en demeure")).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[2]!.textContent).toContain("3");
  });

  it("boutons « Monter la pièce 3 » / « Descendre la pièce 3 » appellent onMove ; désactivés aux extrémités", () => {
    const onMove = vi.fn();
    renderTable(three(), { onMove });
    fireEvent.click(screen.getByRole("button", { name: "Monter la pièce 3" }));
    expect(onMove).toHaveBeenCalledWith("c", "up");
    fireEvent.click(screen.getByRole("button", { name: "Descendre la pièce 1" }));
    expect(onMove).toHaveBeenCalledWith("a", "down");
    expect((screen.getByRole("button", { name: "Monter la pièce 1" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Descendre la pièce 3" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("le bouton « Renommer » ouvre un champ, Entrée enregistre le nouvel intitulé", () => {
    const onRename = vi.fn();
    renderTable(three(), { onRename });
    fireEvent.click(screen.getByRole("button", { name: "Renommer la pièce 2" }));
    const input = screen.getByRole("textbox", { name: "Intitulé de la pièce 2" }) as HTMLInputElement;
    expect(input.value).toBe("Quittance");
    fireEvent.change(input, { target: { value: "Quittance de mars" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("b", "Quittance de mars");
    expect(screen.queryByRole("textbox", { name: "Intitulé de la pièce 2" })).toBeNull();
  });

  // Une pièce prête s'ouvre au clic (lien) : le double-clic ne renomme que les pièces qui ne s'ouvrent pas
  // (en échec, en traitement) ; partout ailleurs, le bouton « Renommer ».
  it("le double-clic sur l'intitulé d'une pièce en échec ouvre le champ ; Échap annule sans enregistrer", () => {
    const onRename = vi.fn();
    renderTable(
      [piece({ docId: "a", name: "a.pdf", pieceNumber: 1, pieceLabel: "Bail", status: "failed", category: { tone: "error", icon: Clock, label: "Échec" } })],
      { onRename },
    );
    fireEvent.doubleClick(screen.getByText("Bail"));
    const input = screen.getByRole("textbox", { name: "Intitulé de la pièce 1" });
    fireEvent.change(input, { target: { value: "Autre" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText("Bail")).toBeTruthy();
  });

  it("l'ouverture de l'édition sélectionne tout l'intitulé", () => {
    renderTable(three(), { onRename: vi.fn() });
    fireEvent.click(screen.getByRole("button", { name: "Renommer la pièce 2" }));
    const input = screen.getByRole("textbox", { name: "Intitulé de la pièce 2" }) as HTMLInputElement;
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("Quittance".length);
  });

  it("pièces sans numéro (données anciennes) : numéro de position, aucun plantage", () => {
    renderTable([piece({ docId: "x", name: "x.pdf" })], { onMove: vi.fn() });
    expect(screen.getByRole("button", { name: "Monter la pièce 1" })).toBeTruthy();
  });
});

describe("PiecesTable — intitulé et nom de fichier", () => {
  it("intitulé et nom de fichier d'origine dans deux éléments distincts", () => {
    renderTable([piece({ name: "lettre-licenciement.pdf", pieceNumber: 1, pieceLabel: "Lettre de licenciement du 3 octobre 2026" })]);
    const label = screen.getByText("Lettre de licenciement du 3 octobre 2026");
    const file = screen.getByText("lettre-licenciement.pdf");
    expect(label).not.toBe(file);
    expect(label.contains(file)).toBe(false);
    expect(file.className).toContain("text-xs");
    expect(file.className).toContain("text-muted-foreground");
  });

  it("sans intitulé : le nom de fichier seul, une seule fois", () => {
    renderTable([piece({ name: "contrat.pdf", pieceNumber: 1 })]);
    expect(screen.getAllByText("contrat.pdf")).toHaveLength(1);
  });

  it("intitulé identique au nom de fichier : pas de doublon", () => {
    renderTable([piece({ name: "contrat.pdf", pieceNumber: 1, pieceLabel: "contrat.pdf" })]);
    expect(screen.getAllByText("contrat.pdf")).toHaveLength(1);
  });

  it("intitulé égal au nom de fichier sans extension : le nom de fichier n'est pas répété dessous", () => {
    renderTable([piece({ name: "convocation-prudhommes.txt", pieceNumber: 1, pieceLabel: "convocation-prudhommes" })]);
    expect(screen.getByText("convocation-prudhommes")).toBeTruthy();
    expect(screen.queryByText("convocation-prudhommes.txt")).toBeNull();
  });

  it("les en-têtes « N° » et « Document » sont distincts et la cellule tronque avec le texte complet en title", () => {
    renderTable([piece({ name: "a.pdf", pieceNumber: 1, pieceLabel: "Un intitulé très long" })]);
    const n = screen.getByText("N°");
    const doc = screen.getByText("Document");
    expect(n).not.toBe(doc);
    expect(n.tagName).toBe("TH");
    expect(doc.tagName).toBe("TH");
    expect(screen.getByText("Un intitulé très long").getAttribute("title")).toContain("Un intitulé très long");
    expect(screen.getByText("Un intitulé très long").className).toContain("truncate");
  });
});

describe("PiecesTable — accès au clavier", () => {
  it("l'intitulé d'une pièce prête est un lien vers la pièce, atteignable à la tabulation", () => {
    renderTable([piece({ docId: "a", name: "a.pdf", pieceNumber: 1, pieceLabel: "Bail" })]);
    const link = screen.getByRole("link", { name: "Bail" });
    expect(link.getAttribute("href")).toBe("/cases/c1/pieces/a");
  });

  it("une pièce en traitement n'a pas de lien (elle ne s'ouvre pas encore)", () => {
    renderTable([
      piece({ docId: "a", name: "a.pdf", status: "converting", category: { tone: "info", icon: Clock, label: "En cours" }, createdAt: new Date().toISOString() }),
    ]);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
