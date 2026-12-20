import { z } from "zod";

function isLegalPackVersion(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 3 && parts.length !== 4) return false;

  const [year, month, day, revision] = parts;
  return (
    hasDigitLength(year, 4) &&
    hasDigitLength(month, 2) &&
    hasDigitLength(day, 2) &&
    (revision === undefined || hasDigitLength(revision, revision.length))
  );
}

function isAppVersion(value: string): boolean {
  const parts = value.split(".");
  return parts.length >= 3 && parts.every((part) => hasDigitLength(part, part.length));
}

function isSafeIdentifier(value: string): boolean {
  if (value.length === 0 || value.length > 80) return false;
  for (const char of value) {
    const code = char.charCodeAt(0);
    const isLowercaseLetter = code >= 97 && code <= 122;
    const isNumber = code >= 48 && code <= 57;
    if (!isLowercaseLetter && !isNumber && char !== "-") return false;
  }
  return true;
}

function hasDigitLength(value: string | undefined, length: number): boolean {
  if (value === undefined || value.length !== length || value.length === 0) return false;
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

export const CountrySchema = z.enum(["FR", "CA", "US"]);
export const JurisdictionIdSchema = z.enum(["FR", "CA-FED", "CA-QC", "US-FED", "US-CA", "US-NY"]);
export const LegalSourceKindSchema = z.enum(["statute", "case_law", "regulation", "administrative_guidance", "convention", "constit"]);
export const LegalSourceTrustSchema = z.enum(["official", "trusted_public", "disabled"]);

export const LegalSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  domain: z.string().min(3),
  baseUrl: z.string().url(),
  kinds: z.array(LegalSourceKindSchema).min(1),
  trust: LegalSourceTrustSchema,
  requiresApiKey: z.boolean(),
});

export const JurisdictionProfileSchema = z.object({
  id: JurisdictionIdSchema,
  country: CountrySchema,
  region: z.string().min(1).optional(),
  label: z.string().min(1),
  defaultLanguage: z.enum(["fr", "en"]),
  sources: z.array(LegalSourceSchema).min(1),
});

export const LegalPackCoverageSchema = z.object({
  label: z.string().min(12).max(240),
  canonicalNotice: z.string().min(12).max(400),
  jurisdictions: z.array(JurisdictionIdSchema).min(1),
  sourceKinds: z.array(LegalSourceKindSchema).min(1),
});

/**
 * Plafond de taille d'un delta de pack (somme des octets de ses fichiers) : 256 Mio. L'app installée lit un delta
 * entier en mémoire. Une seule définition : le fabricant n'en émet pas de plus gros, le publieur et la promotion en
 * refusent un plus gros.
 */
export const MAX_LEGAL_PACK_DELTA_BYTES = 256 * 1024 * 1024;

export const LegalPackManifestSchema = z.object({
  packId: z.string().refine(isSafeIdentifier, "Expected safe pack identifier"),
  jurisdictionId: JurisdictionIdSchema,
  version: z.string().refine(isLegalPackVersion, "Expected legal pack version YYYY.MM.DD or YYYY.MM.DD.N"),
  generatedAt: z.string().datetime(),
  minAppVersion: z.string().refine(isAppVersion, "Expected app version X.Y.Z"),
  coverage: LegalPackCoverageSchema,
  clientSearchIndex: z.boolean().optional(),
  // Tiering (plan fast-install Phase 2). `tier` = palier de CE pack : "core"
  // (codes/lois/règlements — petit, installé en premier) ou "case_law"
  // (jurisprudence — gros, en arrière-plan). Absent = pack mono historique
  // (tout-en-un). `additionalTiers` n'est présent que sur le manifeste "core" et
  // liste les paliers à installer APRÈS lui (chemin relatif à `<base>/<jid>/`,
  // ex. "case_law" → `<base>/<jid>/case_law/manifest.json`). Additifs/optionnels ;
  // DOIVENT être déclarés ici (la signature Ed25519 est vérifiée sur le manifeste
  // PARSÉ — un champ strippé invaliderait des signatures valides).
  tier: z.enum(["core", "case_law"]).optional(),
  // Marque d'un pack fabriqué par-dessus un trou de deltas LEGI (essai seulement) : la DILA ne listait plus tous les
  // deltas entre le dernier appliqué (`sinceTimestamp`) et le plus ancien encore listé (`oldestDelta`), des jours de
  // textes manquent. Dans le manifeste signé pour ne pas dépendre de la seule lignée, non signée. Absente sans trou :
  // un manifeste sans trou garde exactement les mêmes octets. Un pack marqué n'est jamais promu ni servi.
  deltaGap: z
    .object({ sinceTimestamp: z.string().regex(/^\d{8}-\d{6}$/), oldestDelta: z.string().regex(/^\d{8}-\d{6}$/) })
    .strict()
    .optional(),
  additionalTiers: z
    .array(
      z.object({
        tier: z.enum(["core", "case_law"]),
        path: z.string().min(1).refine(isSafeIdentifier, "Expected safe tier path segment"),
      }),
    )
    .optional(),
  sourceSnapshot: z
    .array(
      z.object({
        sourceId: z.string().min(1),
        checkedAt: z.string().datetime(),
        upstreamVersion: z.string().min(1),
      }),
    )
    .min(1),
  // Per-source volume stats (documents count + uncompressed UTF-8 text bytes),
  // written by the pack builder for the desktop pack UI. Additive and optional:
  // legacy manifests without it must keep parsing. It MUST be declared here
  // (not stripped by zod) because the Ed25519 signature is verified over the
  // PARSED manifest — stripping the field would invalidate valid signatures.
  sourceStats: z
    .array(
      z.object({
        sourceId: z.string().min(1),
        documents: z.number().int().nonnegative(),
        bytes: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  artifacts: z
    .array(
      z.object({
        path: z.string().min(1),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        bytes: z.number().int().nonnegative(),
        role: z.enum([
          "metadata",
          "index",
          "citations",
          "toc",
          "documents",
          "connector_config",
          "search_index",
        ]),
        // For gzip-compressed artifacts (`*.jsonl.gz`), the sha256/bytes above are
        // of the COMPRESSED file. These optional fields carry the sha256/bytes of
        // the DECOMPRESSED content so the runtime anti-tamper check can verify the
        // plain `*.jsonl` files the app actually reads after gunzip.
        uncompressedSha256: z.string().optional(),
        uncompressedBytes: z.number().optional(),
      }),
    )
    .min(1),
});

export const DeltaArtifactSchema = z.object({
  path: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().nonnegative(),
  role: z.string().min(1),
});

export const DeltaManifestSchema = z.object({
  packId: z.string().refine(isSafeIdentifier, "Expected safe pack identifier"),
  jurisdictionId: JurisdictionIdSchema,
  fromVersion: z.string().refine(isLegalPackVersion, "Expected legal pack version YYYY.MM.DD or YYYY.MM.DD.N"),
  toVersion: z.string().refine(isLegalPackVersion, "Expected legal pack version YYYY.MM.DD or YYYY.MM.DD.N"),
  generatedAt: z.string().datetime(),
  addedCount: z.number().int().nonnegative(),
  updatedCount: z.number().int().nonnegative(),
  removedCount: z.number().int().nonnegative(),
  artifacts: z.array(DeltaArtifactSchema).min(1),
});

// Release notes (« note de version ») — texte de changelog destiné à l'UI desktop.
// NON signé et NON autoritaire : l'app ne s'en sert jamais pour router un download,
// seulement pour afficher ce qui a changé. Généré par le builder à chaque nouvelle
// version (cf. emitDelta), servi PUBLIC par le portail comme manifest.json.
export const ReleaseNoteHighlightSchema = z.object({
  // "code" = textes/articles groupés par codeTitle ; "case_law" = décisions.
  kind: z.enum(["code", "case_law"]),
  label: z.string().min(1),
  added: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  // Numéros d'article (kind="code") ou de décision (kind="case_law"), plafonnés ;
  // le surplus est résumé par `overflow` (« +X autres »).
  items: z.array(z.string().min(1)).max(50),
  overflow: z.number().int().nonnegative(),
});

export const ReleaseNoteSourceSchema = z.object({
  sourceId: z.string().min(1),
  label: z.string().min(1),
  added: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  highlights: z.array(ReleaseNoteHighlightSchema),
});

const ReleaseNoteTotalsSchema = z.object({
  added: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
});

export const ReleaseNotesSchema = z.object({
  packId: z.string().refine(isSafeIdentifier, "Expected safe pack identifier"),
  jurisdictionId: JurisdictionIdSchema,
  version: z.string().refine(isLegalPackVersion, "Expected legal pack version YYYY.MM.DD or YYYY.MM.DD.N"),
  fromVersion: z.string().refine(isLegalPackVersion, "Expected legal pack version YYYY.MM.DD or YYYY.MM.DD.N"),
  generatedAt: z.string().datetime(),
  totals: ReleaseNoteTotalsSchema,
  sources: z.array(ReleaseNoteSourceSchema),
});

export const ReleaseNotesIndexEntrySchema = z.object({
  version: z.string().refine(isLegalPackVersion, "Expected legal pack version YYYY.MM.DD or YYYY.MM.DD.N"),
  fromVersion: z.string().refine(isLegalPackVersion, "Expected legal pack version YYYY.MM.DD or YYYY.MM.DD.N"),
  generatedAt: z.string().datetime(),
  totals: ReleaseNoteTotalsSchema,
  // Résumé une-ligne pré-rendu, ex. « Code civil : 12 modifiés, 3 ajoutés ; Cassation : 40 nouvelles décisions ».
  summary: z.string().min(1),
  // Chemin relatif au pack, ex. "release-notes/2026.06.13.json".
  path: z.string().min(1),
});

export const ReleaseNotesIndexSchema = z.object({
  jurisdictionId: JurisdictionIdSchema,
  notes: z.array(ReleaseNotesIndexEntrySchema),
});

export type Country = z.infer<typeof CountrySchema>;
export type JurisdictionId = z.infer<typeof JurisdictionIdSchema>;
export type DeltaManifest = z.infer<typeof DeltaManifestSchema>;
export type ReleaseNoteHighlight = z.infer<typeof ReleaseNoteHighlightSchema>;
export type ReleaseNoteSource = z.infer<typeof ReleaseNoteSourceSchema>;
export type ReleaseNotes = z.infer<typeof ReleaseNotesSchema>;
export type ReleaseNotesIndexEntry = z.infer<typeof ReleaseNotesIndexEntrySchema>;
export type ReleaseNotesIndex = z.infer<typeof ReleaseNotesIndexSchema>;
export type LegalSourceKind = z.infer<typeof LegalSourceKindSchema>;
export type LegalSourceTrust = z.infer<typeof LegalSourceTrustSchema>;
export type LegalSource = z.infer<typeof LegalSourceSchema>;
export type JurisdictionProfile = z.infer<typeof JurisdictionProfileSchema>;
export type LegalPackCoverage = z.infer<typeof LegalPackCoverageSchema>;
export type LegalPackManifest = z.infer<typeof LegalPackManifestSchema>;

export interface LegalLibraryDocument {
  id: string;
  jurisdictionId: JurisdictionId;
  sourceId: string;
  sourceKind: LegalSourceKind;
  title: string;
  citation: string;
  url: string;
  effectiveDate: string | null;
  updatedAt: string;
  codeTitle: string | null;
  articleNumber: string | null;
  decisionNumber: string | null;
  parentPath: string[];
  metadata: Record<string, string>;
  text: string;
}
