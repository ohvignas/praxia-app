import { describe, it, expect } from "vitest";
import { mapCaseDtoToFixture, mapDocumentDtoToPiece, type CaseDocumentDto, type CaseDto } from "../cases";

const dto: CaseDto = {
  id: "seed-case-0190",
  reference: "2024/0190",
  client_name: "SCI Les Tilleuls",
  matter: "Contentieux fiscal immobilier",
  sensitivity: "max",
  jurisdiction_id: "FR",
  created_at: new Date().toISOString(),
  pieces_count: 0,
};

describe("mapCaseDtoToFixture", () => {
  it("uses the stable dto.id for routing (NOT the reference, which can contain '/')", () => {
    const f = mapCaseDtoToFixture(dto);
    expect(f.id).toBe("seed-case-0190"); // route param — must be slash-free stable id
    expect(f.ref).toBe("2024/0190"); // human-visible reference, kept separate
    expect(f.id).not.toContain("/");
  });

  it("propagates workflow_status from the DTO", () => {
    const f = mapCaseDtoToFixture({ ...dto, workflow_status: "hearing" });
    expect(f.workflow_status).toBe("hearing");
  });

  it("defaults missing workflow_status to active", () => {
    const f = mapCaseDtoToFixture(dto);
    expect(f.workflow_status).toBe("active");
  });

  it("C-1 : propage l'avocat adverse", () => {
    expect(mapCaseDtoToFixture({ ...dto, opposing_counsel: "Me Durand" }).opposing_counsel).toBe("Me Durand");
    expect(mapCaseDtoToFixture(dto).opposing_counsel).toBeUndefined();
  });

  it("propagates created_at ISO from the DTO", () => {
    const f = mapCaseDtoToFixture(dto);
    expect(f.created_at).toBe(dto.created_at);
  });
});

describe("mapDocumentDtoToPiece", () => {
  const doc: CaseDocumentDto = {
    id: "d1",
    case_id: "c1",
    name: "scan.pdf",
    size_bytes: 10,
    sha256: "x",
    status: "indexed",
    created_at: "2026-05-01T10:00:00Z",
    source_root_name: "root",
    source_relative_path: "scan.pdf",
    normalized_path: null,
    normalization_engine: null,
    metadata_path: null,
    error: null,
    indexed_at: "2026-05-01T10:00:00Z",
  };

  it("pièce indexée lisible : « Prête »", () => {
    const p = mapDocumentDtoToPiece({ ...doc, chunk_count: 4 });
    expect(p.category.label).toBe("Prête");
    expect(p.noReadableText).toBe(false);
  });

  it("pièce indexée sans aucun passage : « Aucun texte lisible », jamais « Prête »", () => {
    const p = mapDocumentDtoToPiece({ ...doc, chunk_count: 0 });
    expect(p.category.label).toBe("Aucun texte lisible");
    expect(p.category.tone).toBe("warning");
    expect(p.noReadableText).toBe(true);
  });

  it("reprend le numéro et l'intitulé de la pièce", () => {
    const p = mapDocumentDtoToPiece({ ...doc, piece_number: 3, piece_label: "Bail commercial" });
    expect(p.pieceNumber).toBe(3);
    expect(p.pieceLabel).toBe("Bail commercial");
  });

  it("ancienne donnée sans numéro : champs absents", () => {
    const p = mapDocumentDtoToPiece(doc);
    expect(p.pieceNumber).toBeUndefined();
    expect(p.pieceLabel).toBeUndefined();
  });
});

describe("mapCaseDtoToFixture — date de création en clair", () => {
  const ago = (ms: number) => mapCaseDtoToFixture({ ...dto, created_at: new Date(Date.now() - ms).toISOString() }).updated;
  const H = 3_600_000;
  it("heures, jours et semaines écrits en toutes lettres, accordés", () => {
    expect(ago(60_000)).toBe("à l'instant");
    expect(ago(1 * H + 60_000)).toBe("il y a 1 h");
    expect(ago(5 * H)).toBe("il y a 5 h");
    expect(ago(25 * H)).toBe("il y a 1 jour");
    expect(ago(3 * 24 * H)).toBe("il y a 3 jours");
    expect(ago(8 * 24 * H)).toBe("il y a 1 semaine");
    expect(ago(15 * 24 * H)).toBe("il y a 2 semaines");
  });
});
