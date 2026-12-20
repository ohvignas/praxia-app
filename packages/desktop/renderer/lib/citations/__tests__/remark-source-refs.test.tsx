import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { resetCitationDocsCache } from "../use-citation-docs";
import { SourcedMarkdown } from "@/components/citations/SourcedMarkdown";
import type { PraxiaSource } from "@/lib/api/chat";

const navigate = vi.fn();
vi.mock("react-router-dom", async () => ({
  ...(await vi.importActual<object>("react-router-dom")),
  useNavigate: () => navigate,
}));

let docs: Array<{ docId: string; name: string }> = [];
let listMode: "ok" | "fail" | "pending" = "ok";
const listCaseDocuments = vi.fn((_id: string) => {
  if (listMode === "pending") return new Promise(() => undefined);
  if (listMode === "fail") return Promise.reject(new Error("réseau"));
  return Promise.resolve({ data: docs.map((d) => ({ id: d.docId, name: d.name })) });
});
vi.mock("@/lib/api/cases", () => ({ listCaseDocuments: (id: string) => listCaseDocuments(id) }));

const src = (over: Partial<PraxiaSource> = {}): PraxiaSource => ({
  n: 1,
  label: "lettre.txt",
  documentId: "d1",
  type: "document",
  snippet: "pour les faits suivants",
  score: 1,
  ...over,
});

const view = (text: string, sources: PraxiaSource[]) =>
  render(
    <MemoryRouter>
      <SourcedMarkdown text={text} sources={sources} caseId="c1" />
    </MemoryRouter>,
  );

const ready = () => waitFor(() => expect(listCaseDocuments).toHaveBeenCalled()).then(() => new Promise((r) => setTimeout(r, 0)));

beforeEach(() => {
  cleanup();
  resetCitationDocsCache();
  listCaseDocuments.mockClear();
  listMode = "ok";
  navigate.mockReset();
  docs = [{ docId: "d1", name: "lettre.txt" }];
});

describe("SourcedMarkdown", () => {
  it("[1] connu produit un button accessible qui ouvre la pièce au passage", async () => {
    view("Faits établis [1].", [src()]);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la pièce lettre.txt" }));
    expect(navigate).toHaveBeenCalledWith("/cases/c1/pieces/d1?passage=pour%20les%20faits%20suivants");
  });

  it("[3] absent des sources reste du texte", () => {
    view("Faits [3].", [src()]);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/Faits \[3\]\./)).toBeTruthy();
  });

  it("source « Pièces non lues » (sans pièce) citée : reste du texte, jamais « introuvable »", () => {
    const unread = src({ n: 2, label: "Pièces non lues", snippet: "en préparation : a.pdf" });
    delete unread.documentId;
    view("Voir [2].", [src(), unread]);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/Voir \[2\]\./)).toBeTruthy();
  });

  it("citation [Pièce: …] inconnue : pastille non cliquable", async () => {
    view("Voir [Pièce: contrat.pdf].", []);
    await ready();
    const btn = screen.getByRole("button", { name: "Ouvrir la pièce contrat.pdf" });
    expect(btn.getAttribute("aria-disabled")).toBe("true");
    expect(btn.getAttribute("title")).toBe("Pièce introuvable dans ce dossier");
    fireEvent.click(btn);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("libellé ambigu : ouvre l'onglet Pièces, jamais un document au hasard", async () => {
    docs = [
      { docId: "a", name: "lettre.pdf" },
      { docId: "b", name: "lettre.pdf" },
    ];
    view("Voir [Pièce: lettre.pdf].", []);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la pièce lettre.pdf" }));
    expect(navigate).toHaveBeenCalledWith("/cases/c1/pieces");
  });

  it("citation connue ouvre la pièce par son identifiant", async () => {
    view("Voir [Pièce: lettre.txt — p. 2].", []);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la pièce lettre.txt, page 2" }));
    expect(navigate).toHaveBeenCalledWith("/cases/c1/pieces/d1");
  });

  it("source dont documentId n'est plus dans le dossier : non cliquable", async () => {
    view("Fait [1].", [src({ documentId: "zzz" })]);
    await ready();
    expect(screen.getByRole("button").getAttribute("aria-disabled")).toBe("true");
  });

  it("une seule requête de liste pour plusieurs pastilles de la même affaire", async () => {
    view("[Pièce: lettre.txt] [Pièce: lettre.txt] [Pièce: contrat.pdf]", []);
    await ready();
    expect(listCaseDocuments).toHaveBeenCalledTimes(1);
  });

  it("pendant le chargement : pastille neutre, jamais « introuvable »", () => {
    listMode = "pending";
    view("Voir [Pièce: lettre.txt].", []);
    const btn = screen.getByRole("button");
    expect(btn.getAttribute("title")).not.toBe("Pièce introuvable dans ce dossier");
    expect(btn.getAttribute("aria-disabled")).toBe("true");
  });

  it("échec du chargement : pastille neutre, jamais « introuvable »", async () => {
    listMode = "fail";
    view("Voir [Pièce: lettre.txt].", []);
    await ready();
    expect(screen.getByRole("button").getAttribute("title")).not.toBe("Pièce introuvable dans ce dossier");
  });
});
