// Rangées du tableau de la bibliothèque en ligne, calculées sur `/health` : une rangée par source servie, jamais
// masquée (une source inconnue du catalogue garde son identifiant rendu lisible). Rien d'inventé : sans décompte, la
// rangée affiche « — » et le total ne compte que les valeurs connues.
import type { LegalApiHealthResult } from "../../praxia-bridge.d";
import { indexSources } from "@/lib/legal-api-status";

export type LibraryFamily =
  | "lois"
  | "judiciaire"
  | "administrative"
  | "constitutionnel"
  | "conventions"
  | "fiscal"
  | "cnil"
  | "parlement"
  | "autres";

export const FAMILY_ORDER: readonly LibraryFamily[] = [
  "lois",
  "judiciaire",
  "administrative",
  "constitutionnel",
  "conventions",
  "fiscal",
  "cnil",
  "parlement",
  "autres",
];

export const FAMILY_LABELS: Record<LibraryFamily, string> = {
  lois: "Lois et codes",
  judiciaire: "Jurisprudence judiciaire",
  administrative: "Jurisprudence administrative",
  constitutionnel: "Constitutionnel",
  conventions: "Conventions collectives",
  fiscal: "Doctrine fiscale",
  cnil: "CNIL",
  parlement: "Parlement, questions écrites",
  autres: "Autres sources",
};

interface CatalogEntry {
  title: string;
  description: string;
  sigle: string | null;
  family: LibraryFamily;
  /**
   * Seuil de fraîcheur (heures) de la veille existante : `freshnessMaxHours` du registre
   * packages/praxia-legal-server-index/sources-registry.json (test de cohérence : legal-library-rows.test.ts).
   * `null` : le registre ne fixe pas de seuil, aucun avertissement.
   */
  maxHours: number | null;
}

/** Titres et descriptions : libellés du registre des sources (sources-registry.json, champ `label`). */
export const LIBRARY_CATALOG: Readonly<Record<string, CatalogEntry>> = {
  "dila-legifrance-open-data": {
    title: "Codes, lois et règlements",
    description: "Versions en vigueur et historiques",
    sigle: "LEGI",
    family: "lois",
    maxHours: 48,
  },
  "dila-dole": { title: "Dossiers législatifs", description: "Du projet à la loi publiée", sigle: "DOLE", family: "lois", maxHours: 48 },
  judilibre: {
    title: "Cour de cassation",
    description: "Décisions depuis 2015",
    sigle: "Judilibre",
    family: "judiciaire",
    // Copie du pack, statique depuis le 2026-12-18 : pas de seuil de fraîcheur, comme le registre.
    maxHours: null,
  },
  "judilibre-cc": {
    title: "Cour de cassation, décisions récentes",
    description: "Lues chaque jour sur l'API Judilibre",
    sigle: "Judilibre",
    family: "judiciaire",
    maxHours: 48,
  },
  "justice-admin-ce": { title: "Conseil d'État", description: "Open data, justice administrative", sigle: "CE", family: "administrative", maxHours: 96 },
  "justice-admin-caa": {
    title: "Cours administratives d'appel",
    description: "Open data, justice administrative",
    sigle: "CAA",
    family: "administrative",
    maxHours: 48,
  },
  "justice-admin-ta": {
    title: "Tribunaux administratifs",
    description: "Open data, justice administrative",
    sigle: "TA",
    family: "administrative",
    maxHours: 48,
  },
  jade: {
    title: "Toutes juridictions",
    description: "CE, CAA, TA, Tribunal des conflits",
    sigle: "JADE",
    family: "administrative",
    // Lue en amont chaque jour depuis S4 : même seuil que le registre (48 h).
    maxHours: 48,
  },
  constit: { title: "Conseil constitutionnel", description: "Décisions", sigle: "CONSTIT", family: "constitutionnel", maxHours: 216 },
  kali: { title: "Conventions collectives", description: "Conventions, accords, avenants", sigle: "KALI", family: "conventions", maxHours: 216 },
  bofip: { title: "Doctrine fiscale", description: "BOFiP-Impôts et rescrits", sigle: "BOFiP", family: "fiscal", maxHours: 216 },
  "dila-cnil": { title: "Délibérations de la CNIL", description: "Publiées par la DILA", sigle: "CNIL", family: "cnil", maxHours: 216 },
  "qe-an": { title: "Assemblée nationale", description: "Questions écrites et réponses", sigle: null, family: "parlement", maxHours: 48 },
  "qe-senat": { title: "Sénat", description: "Questions écrites et réponses", sigle: null, family: "parlement", maxHours: 48 },
};

export type Freshness = "fresh" | "stale" | "unknown";

export interface LibraryRow {
  id: string;
  title: string;
  description: string | null;
  sigle: string | null;
  family: LibraryFamily;
  /** Décompte connu ; `null` : « — » à l'écran, hors du total. */
  documents: number | null;
  /** Date ISO telle que servie (date seule ou horodatage) ; `null` : « — ». */
  lastUpdate: string | null;
  /** Âge en jours entiers à `now` ; `null` sans date. */
  ageDays: number | null;
  freshness: Freshness;
  /** Seuil de fraîcheur du registre (heures) ; `null` : pas de seuil. */
  maxHours: number | null;
}

const HOUR = 3_600_000;

/** « dila-foo-bar » → « Dila foo bar » : titre lisible pour une source servie que le catalogue ne connaît pas. */
export function readableSourceId(id: string): string {
  const words = id.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Instant d'une date servie : « 2026-10-28 » (minuit UTC) ou « 2026-11-24T06:30:00Z ». `null` si illisible. */
export function parseServedDate(value: string): number | null {
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

export function libraryRowsOf(result: LegalApiHealthResult | null, now: Date): LibraryRow[] {
  if (result?.kind !== "ok" || result.health.sources === null) return [];
  const rows: LibraryRow[] = [];
  for (const s of indexSources(result.health.sources).values()) {
    if (s.served === false) continue;
    const entry = LIBRARY_CATALOG[s.id];
    const t = s.lastUpdate ? parseServedDate(s.lastUpdate) : null;
    const ageHours = t === null ? null : Math.max(0, (now.getTime() - t) / HOUR);
    const maxHours = entry?.maxHours ?? null;
    rows.push({
      id: s.id,
      title: entry?.title ?? readableSourceId(s.id),
      description: entry?.description ?? null,
      sigle: entry?.sigle ?? null,
      family: entry?.family ?? "autres",
      documents: s.documents,
      lastUpdate: t === null ? null : s.lastUpdate,
      ageDays: ageHours === null ? null : Math.floor(ageHours / 24),
      freshness: ageHours === null || maxHours === null ? "unknown" : ageHours <= maxHours ? "fresh" : "stale",
      maxHours,
    });
  }
  return rows.sort(
    (a, b) => FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family) || (b.documents ?? -1) - (a.documents ?? -1),
  );
}

export interface LibraryTotalsRaw {
  bases: number;
  /** Somme des décomptes connus. */
  documents: number;
  /** Nombre de bases sans décompte (non comptées). */
  uncounted: number;
  /** Date servie la plus récente ; `null` si aucune. */
  lastUpdate: string | null;
}

export function libraryTotalsFromRows(rows: readonly LibraryRow[]): LibraryTotalsRaw | null {
  if (rows.length === 0) return null;
  let latest: string | null = null;
  for (const r of rows) {
    if (r.lastUpdate !== null && (latest === null || parseServedDate(r.lastUpdate)! > parseServedDate(latest)!)) latest = r.lastUpdate;
  }
  return {
    bases: rows.length,
    documents: rows.reduce((sum, r) => sum + (r.documents ?? 0), 0),
    uncounted: rows.filter((r) => r.documents === null).length,
    lastUpdate: latest,
  };
}
