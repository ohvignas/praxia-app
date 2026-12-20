import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { classifyPickedPaths, normalizePickedDocumentPaths } from "../electron/document-picker";

describe("document-picker", () => {
  it("retourne une sélection annulée sans inventer de chemin", () => {
    expect(normalizePickedDocumentPaths({ canceled: true, filePaths: ["/tmp/piece.txt"] })).toEqual({
      canceled: true,
      paths: [],
    });
  });

  it("garde uniquement les chemins absolus sélectionnés", () => {
    expect(
      normalizePickedDocumentPaths({
        canceled: false,
        filePaths: [path.resolve("/tmp/piece.txt"), "relative.txt", ""],
      }),
    ).toEqual({
      canceled: false,
      paths: [path.resolve("/tmp/piece.txt")],
    });
  });
});

describe("document-picker — dossiers et fichiers", () => {
  const NOMS = ["Client S.A.S", "Dossier v2.final", "Dupont.SARL", "M.Roux", "Dr.Smith", "Jean.Paul", "Dossier n°12.bis", "Pièces M. Dupont"];

  it("dit, pour chaque chemin choisi, lequel est un dossier (quel que soit le point dans son nom)", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "picker-"));
    try {
      for (const nom of NOMS) mkdirSync(path.join(root, nom));
      writeFileSync(path.join(root, "a.pdf"), "x");
      writeFileSync(path.join(root, "photos.zip"), "x");
      const paths = [...NOMS, "a.pdf", "photos.zip", "disparu.pdf"].map((n) => path.join(root, n));
      expect(classifyPickedPaths(paths)).toEqual({
        directories: NOMS.map((n) => path.join(root, n)),
        // Supprimé ou déplacé entre le choix et la lecture : ni dossier ni fichier, signalé comme tel.
        missing: [path.join(root, "disparu.pdf")],
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
