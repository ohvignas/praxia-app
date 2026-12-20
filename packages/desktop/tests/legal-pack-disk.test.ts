import { describe, expect, it } from "vitest";

import {
  DISK_SAFETY_FLOOR_BYTES,
  estimatePackDiskBytes,
  hasRoomToEncryptInPlace,
} from "../electron/legal-pack-disk";

const GB = 1024 ** 3;

describe("estimatePackDiskBytes", () => {
  it("somme staging compressé + actif décompressé + index estimé + marge", () => {
    const artifacts = [
      { path: "coverage.json", bytes: 1 * GB, role: "metadata" as const },
      { path: "chunks.jsonl.gz", bytes: 2 * GB, role: "index" as const, uncompressedBytes: 10 * GB },
      { path: "documents.jsonl.gz", bytes: 1 * GB, role: "documents" as const, uncompressedBytes: 9 * GB },
    ];
    const estimate = estimatePackDiskBytes(artifacts);
    // client-build (pas de search_index) : staging 4 Go + actif (1+10+9) Go
    // + index client 4,8×10 Go (search.sqlite + journal build + journal rekey) + marge client 10 Go.
    expect(estimate).toBe(4 * GB + 20 * GB + 48 * GB + 10 * GB);
  });

  it("pack shardé : l'index est estimé sur la SOMME des blocs shards/chunks/", () => {
    const artifacts = [
      { path: "shards/chunks/legi-00-aaaaaaaaaaaa.jsonl.gz", bytes: 1 * GB, role: "index" as const, uncompressedBytes: 6 * GB },
      { path: "shards/chunks/judilibre-bbbbbbbbbbbb.jsonl.gz", bytes: 1 * GB, role: "index" as const, uncompressedBytes: 4 * GB },
      { path: "shards/documents/legi-00-cccccccccccc.jsonl.gz", bytes: 1 * GB, role: "documents" as const, uncompressedBytes: 9 * GB },
    ];
    const estimate = estimatePackDiskBytes(artifacts);
    // staging 3 Go + actif (6+4+9) Go + index client 4,8×(6+4) Go + marge client 10 Go
    expect(estimate).toBe(3 * GB + 19 * GB + 48 * GB + 10 * GB);
  });

  it("sans uncompressedBytes (pack legacy non gzip) : retombe sur bytes", () => {
    const artifacts = [{ path: "chunks.jsonl", bytes: 3 * GB, role: "index" as const }];
    // path "chunks.jsonl" non capté par le filtre .gz/shards → index projeté 0 ;
    // pas de search_index → marge client 10 Go. staging 3 + actif 3 + 0 + 10.
    expect(estimatePackDiskBytes(artifacts)).toBe(3 * GB + 3 * GB + 10 * GB);
  });

  it("index prébuild shippé (search_index) : PAS de projection chunks×0,9 (déjà compté)", () => {
    // Pack v2 (clientSearchIndex:false) : search.sqlite.gz est un artefact à part
    // entière — son uncompressedBytes est DÉJÀ dans la somme `active`. Ajouter en
    // plus chunks×0,9 double-compterait l'index → surestimation → ENOSPC à tort.
    const artifacts = [
      { path: "coverage.json", bytes: 1 * GB, role: "metadata" as const },
      { path: "chunks.jsonl.gz", bytes: 2 * GB, role: "index" as const, uncompressedBytes: 10 * GB },
      { path: "documents.jsonl.gz", bytes: 1 * GB, role: "documents" as const, uncompressedBytes: 9 * GB },
      { path: "search.sqlite.gz", bytes: 2 * GB, role: "search_index" as const, uncompressedBytes: 9 * GB },
    ];
    const estimate = estimatePackDiskBytes(artifacts);
    // staging (1+2+1+2) Go + actif (1+10+9+9) Go + PAS d'index projeté + marge 2 Go.
    expect(estimate).toBe(6 * GB + 29 * GB + 2 * GB);
  });

  it("sans index prébuild (clientSearchIndex) : projette chunks×2,5 + grosse marge", () => {
    // Aucun artefact search_index → le client RECONSTRUIT l'index depuis chunks :
    // on projette 2,5× (FTS + journal de build) + 10 Go de marge (sinon on
    // sous-estime et on sature le disque en cours d'index — cf. jurisprudence FR).
    const artifacts = [
      { path: "chunks.jsonl.gz", bytes: 2 * GB, role: "index" as const, uncompressedBytes: 10 * GB },
      { path: "documents.jsonl.gz", bytes: 1 * GB, role: "documents" as const, uncompressedBytes: 9 * GB },
    ];
    const estimate = estimatePackDiskBytes(artifacts);
    // staging 3 Go + actif (10+9) Go + index client 4,8×10 Go + marge client 10 Go.
    expect(estimate).toBe(3 * GB + 19 * GB + 48 * GB + 10 * GB);
  });

  it("index client : couvre le journal de rollback du PRAGMA hexrekey (chiffrement SQLCipher)", () => {
    // Régression : l'ancien facteur 2,5 ne budgétait que search.sqlite + journal de
    // build. Le chiffrement `encryptLegalPackDbInPlace` fait un `PRAGMA hexrekey` qui
    // ré-écrit chaque page dans une transaction → journal de rollback ≈ taille de la
    // base (~1× search.sqlite ≈ 2,3× chunks) EN PLUS. Sans ce poste, la garde de
    // démarrage passait puis le rekey saturait le disque (jurisprudence FR : 50 Go → 0).
    const chunks = 10 * GB;
    const artifacts = [
      { path: "chunks.jsonl.gz", bytes: 2 * GB, role: "index" as const, uncompressedBytes: chunks },
    ];
    const estimate = estimatePackDiskBytes(artifacts);
    // staging 2 + actif 10 + index 4,8×10 + marge 10. L'index DOIT inclure ~2,3×chunks
    // de journal de rekey en plus des ~2,5×chunks de l'ancien calcul.
    expect(estimate).toBe(2 * GB + 10 * GB + 48 * GB + 10 * GB);
    // Garde-fou anti-régression : l'index projeté couvre au moins 2× search.sqlite
    // (base + journal de rekey), donc strictement plus que l'ancien 2,5×chunks.
    expect(estimate).toBeGreaterThan(2 * GB + 10 * GB + 25 * GB + 10 * GB);
  });

  // Task 3.2 WS3 — palier jurisprudence PRÉBUILD (~30 Go, rentre sur 50 Go libres)
  // Avant WS1/WS3, clientSearchIndex:true → estimation ~55 Go (chunks 9,7 Go
  // × 2,5 + marges) → garde-fou refusait l'install sur la plupart des machines.
  // Après pré-indexation côté serveur : l'estimation doit être ~30-32 Go (PAS 55 Go).
  it("palier jurisprudence PRÉBUILD : empreinte ~30 Go (pas ~55 Go), rentre sur 50 Go libres", () => {
    // Artefacts réalistes du palier jurisprudence pré-indexé (valeurs arrondies) :
    // - search.sqlite.gz  : ~6 Go compressés → ~22 Go décompressés (index FTS)
    // - documents.jsonl.gz: ~1 Go compressés → ~4 Go décompressés
    // - toc.jsonl.gz      : ~0,1 Go compressés → ~0,3 Go décompressés
    // - citations.jsonl   : ~0,1 Go plain
    // - metadata/coverage : négligeable (~0 Go)
    const artifacts = [
      { path: "search.sqlite.gz", bytes: 6 * GB, role: "search_index" as const, uncompressedBytes: 22 * GB },
      { path: "documents.jsonl.gz", bytes: 1 * GB, role: "documents" as const, uncompressedBytes: 4 * GB },
      { path: "toc.jsonl.gz", bytes: 0.1 * GB, role: "toc" as const, uncompressedBytes: 0.3 * GB },
      { path: "citations.jsonl", bytes: 0.1 * GB, role: "citations" as const },
      { path: "coverage.json", bytes: 0, role: "metadata" as const },
      { path: "metadata.json", bytes: 0, role: "metadata" as const },
    ];
    const estimate = estimatePackDiskBytes(artifacts);
    // staging  = 6 + 1 + 0,1 + 0,1 = ~7,2 Go
    // active   = 22 + 4 + 0,3 + 0,1 = ~26,4 Go (search_index déjà compté → 0 projection)
    // index    = 0 (search_index présent → pas de projection 2,5×chunks)
    // marge    = 2 Go (PREBUILT_MARGIN_BYTES, PAS 10 Go)
    // total    ≈ 35,6 Go (bien < 55 Go de l'ancien chemin clientSearchIndex:true)
    const expectedStaging = (6 + 1 + 0.1 + 0.1) * GB;
    const expectedActive = (22 + 4 + 0.3 + 0.1) * GB;
    const expectedIndex = 0; // prébuild : PAS de projection chunks
    const expectedMargin = 2 * GB; // PREBUILT_MARGIN_BYTES
    expect(estimate).toBe(expectedStaging + expectedActive + expectedIndex + expectedMargin);
    // L'estimation doit rester strictement sous 40 Go (rentre sur 50 Go libres).
    expect(estimate).toBeLessThan(40 * GB);
    // Et être bien inférieure à l'ancienne estimation ~55 Go (clientSearchIndex:true,
    // chunks 9,7 Go × 2,5 + marges → ~60 Go).
    expect(estimate).toBeLessThan(55 * GB);
  });

  it("pack chiffré (encrypted:true) SANS index prébuild : aucun budget de journal de rekey", () => {
    // Chiffré-natif (index bâti chiffré-dès-la-1re-page, journal_mode=OFF) → JAMAIS
    // de rekey in-place côté client, même sans `search_index` prébuild. Le flag
    // `encrypted` doit à lui seul supprimer la projection 4,8×chunks + le journal.
    const artifacts = [
      { path: "chunks.jsonl.gz", bytes: 1_000_000_000, uncompressedBytes: 4_000_000_000, role: "index" as const },
    ];
    const est = estimatePackDiskBytes(artifacts, { encrypted: true });
    const staging = 1_000_000_000; // Σ bytes
    const active = 4_000_000_000; // Σ uncompressed
    const margin = 2 * 1024 ** 3; // PREBUILT_MARGIN_BYTES (pas 10 Go)
    // Pas de projection chunks×4,8 (ce serait ~19 Go de plus) ni de marge client 10 Go.
    expect(est).toBe(staging + active + margin);
  });
});

describe("hasRoomToEncryptInPlace", () => {
  it("refuse si le journal de rekey (~taille base) + plancher dépasse l'espace libre", () => {
    // base 22 Go déjà sur disque ; rekey ajoute ~22 Go de journal + plancher 8 Go.
    // 22 + 8 = 30 Go requis > 25 Go libres → refus (sinon le rekey saturait → corruption).
    expect(hasRoomToEncryptInPlace(22 * GB, 25 * GB)).toBe(false);
  });

  it("accepte si base + plancher tiennent dans l'espace libre", () => {
    // 22 + 8 = 30 Go requis <= 35 Go libres → OK.
    expect(hasRoomToEncryptInPlace(22 * GB, 35 * GB)).toBe(true);
  });

  it("limite exacte : free == dbBytes + plancher → accepte", () => {
    expect(hasRoomToEncryptInPlace(22 * GB, 22 * GB + DISK_SAFETY_FLOOR_BYTES)).toBe(true);
    expect(hasRoomToEncryptInPlace(22 * GB, 22 * GB + DISK_SAFETY_FLOOR_BYTES - 1)).toBe(false);
  });
});
