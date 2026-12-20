import { describe, it, expect } from "vitest";
import { Check } from "lucide-react";
import { ApiError } from "@/lib/api/client";
import { filterPieces, hasAcceptedExtension, importBatchFailureText, importFailureReason, importReportText } from "../pieces-import";
import type { PieceFixture } from "@/lib/fixtures/case-pieces";

describe("importFailureReason", () => {
  it("traduit les refus du serveur, jamais le texte anglais", () => {
    expect(importFailureReason(new ApiError(400, "x", "unsupported document extension: .zip"))).toBe("format non pris en charge");
    expect(importFailureReason(new ApiError(400, "x", "document exceeds 100MB cap: /a.pdf"))).toBe("fichier trop volumineux, 100 Mo au maximum");
    expect(importFailureReason(new ApiError(413, "x"))).toBe("fichier trop volumineux, 100 Mo au maximum");
    expect(importFailureReason(new ApiError(400, "x", "empty upload"))).toBe("fichier vide");
    expect(importFailureReason(new TypeError("Failed to fetch"))).toBe("le service de Praxia ne répond pas");
    expect(importFailureReason(new ApiError(500, "x", "EACCES: permission denied"))).toBe("le fichier n'a pas pu être lu");
  });
});

describe("importReportText", () => {
  it("accorde au singulier et au pluriel", () => {
    expect(importReportText(1, [])).toBe("1 pièce ajoutée.");
    expect(importReportText(11, [{ name: "x.zip", reason: "format non pris en charge" }])).toBe(
      "11 pièces ajoutées. Non importée : x.zip (format non pris en charge).",
    );
    expect(importReportText(0, [{ name: "a", reason: "r" }, { name: "b", reason: "s" }])).toBe("Non importées : a (r) ; b (s).");
  });
});

describe("filterPieces / hasAcceptedExtension", () => {
  const p = (name: string, pieceNumber: number, pieceLabel?: string): PieceFixture => ({
    docId: name, name, type: "PDF", volume: "1 Ko", category: { tone: "success", icon: Check, label: "Prête" }, indexedAt: "", pieceNumber,
    ...(pieceLabel ? { pieceLabel } : {}),
  });
  it("ignore accents et casse ; un nombre vise le numéro et le texte", () => {
    const list = [p("a.pdf", 1, "Décision du 12 mars"), p("b.pdf", 12), p("c.pdf", 3, "Jugement 2024")];
    expect(filterPieces(list, "DECISION").map((x) => x.name)).toEqual(["a.pdf"]);
    expect(filterPieces(list, "12").map((x) => x.name)).toEqual(["a.pdf", "b.pdf"]);
    expect(filterPieces(list, "2024").map((x) => x.name)).toEqual(["c.pdf"]);
    expect(filterPieces(list, "  ")).toHaveLength(3);
  });
  it("garde le numéro d'origine d'une pièce non numérotée dans la liste filtrée", () => {
    const sans: Partial<ReturnType<typeof p>> = p("z.pdf", 0, "Courrier");
    delete sans.pieceNumber;
    const list = [p("a.pdf", 1), p("b.pdf", 2), sans as ReturnType<typeof p>];
    expect(filterPieces(list, "courrier").map((x) => x.pieceNumber)).toEqual([3]);
  });
  it("extensions acceptées, insensibles à la casse", () => {
    expect(hasAcceptedExtension("Contrat.PDF")).toBe(true);
    expect(hasAcceptedExtension("photos.zip")).toBe(false);
  });
});

describe("importBatchFailureText", () => {
  it("un lot refusé d'un bloc : une phrase pour le lot, pas une cause par fichier", () => {
    expect(importBatchFailureText(new ApiError(400, "x", "document exceeds 100MB cap: /b.pdf"))).toBe(
      "Aucun fichier de ce lot n'a été importé : l'un d'eux est trop volumineux (100 Mo au maximum).",
    );
    expect(importBatchFailureText(new ApiError(400, "x", "unsupported document extension: .exe"))).toBe(
      "Aucun fichier de ce lot n'a été importé : l'un d'eux est dans un format non pris en charge.",
    );
    expect(importBatchFailureText(new TypeError("Failed to fetch"))).toBe(
      "Aucun fichier de ce lot n'a été importé : le service de Praxia ne répond pas.",
    );
  });
});
