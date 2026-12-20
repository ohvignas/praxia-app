import { describe, it, expect, vi } from "vitest";
import { buildOpenCaseExecute, buildOpenPiecesExecute } from "../frontend-tools";

const CASES = [{ id: "seed-case-0171", reference: "2024/0171" }];
const resolve = (x: string) =>
  Promise.resolve(
    CASES.find((c) => c.id === x)?.id ?? CASES.find((c) => c.reference === x)?.id ?? null,
  );

describe("ouvrir_dossier", () => {
  it("navigue vers la route du dossier quand le modèle passe l'id", async () => {
    const navigate = vi.fn();
    const out = await buildOpenCaseExecute(navigate, resolve)({ caseId: "seed-case-0171" });
    expect(navigate).toHaveBeenCalledWith("/cases/seed-case-0171");
    expect(out).toMatchObject({ opened: "seed-case-0171" });
  });

  it("résout une référence (2024/0171) vers l'id avant de naviguer", async () => {
    const navigate = vi.fn();
    const out = await buildOpenCaseExecute(navigate, resolve)({ caseId: "2024/0171" });
    expect(navigate).toHaveBeenCalledWith("/cases/seed-case-0171");
    expect(out).toMatchObject({ opened: "seed-case-0171" });
  });

  it("dossier introuvable → pas de navigation + erreur lisible pour le modèle", async () => {
    const navigate = vi.fn();
    const out = await buildOpenCaseExecute(navigate, resolve)({ caseId: "9999/0000" });
    expect(navigate).not.toHaveBeenCalled();
    expect(out).toMatchObject({ error: expect.stringContaining("introuvable") });
    // L'argument écrit par le modèle n'est jamais recopié (il deviendrait une « source » de citation).
    expect(JSON.stringify(out)).not.toContain("9999/0000");
  });
});

describe("ouvrir_pieces", () => {
  it("navigue vers l'onglet Pièces quand le modèle passe l'id", async () => {
    const navigate = vi.fn();
    const out = await buildOpenPiecesExecute(navigate, resolve)({ caseId: "seed-case-0171" });
    expect(navigate).toHaveBeenCalledWith("/cases/seed-case-0171/pieces");
    expect(out).toMatchObject({ opened: "seed-case-0171" });
  });

  it("résout une référence (2024/0171) vers l'id avant de naviguer", async () => {
    const navigate = vi.fn();
    const out = await buildOpenPiecesExecute(navigate, resolve)({ caseId: "2024/0171" });
    expect(navigate).toHaveBeenCalledWith("/cases/seed-case-0171/pieces");
    expect(out).toMatchObject({ opened: "seed-case-0171" });
  });

  it("dossier introuvable → pas de navigation + erreur lisible pour le modèle", async () => {
    const navigate = vi.fn();
    const out = await buildOpenPiecesExecute(navigate, resolve)({ caseId: "9999/0000" });
    expect(navigate).not.toHaveBeenCalled();
    expect(out).toMatchObject({ error: expect.stringContaining("introuvable") });
    // L'argument écrit par le modèle n'est jamais recopié (il deviendrait une « source » de citation).
    expect(JSON.stringify(out)).not.toContain("9999/0000");
  });
});
