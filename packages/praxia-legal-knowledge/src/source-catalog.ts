import { getJurisdictionProfile, listJurisdictionProfiles } from "./jurisdictions.js";
import type { JurisdictionId, LegalSourceKind, LegalSourceTrust } from "./types.js";

export type LegalSourceAvailability = "available_now" | "planned" | "requires_license";
export type LegalUpdateCadence = "hourly" | "daily" | "weekly" | "biweekly" | "monthly" | "manual";

export interface LegalSourceCatalogEntry {
  jurisdictionId: JurisdictionId;
  sourceId: string;
  label: string;
  trust: LegalSourceTrust;
  kinds: LegalSourceKind[];
  availability: LegalSourceAvailability;
  updateCadence: LegalUpdateCadence;
  requiresApiKey: boolean;
  officialUrl: string;
  packStrategy: "signed_bulk_pack" | "signed_delta_pack" | "live_lookup_only";
  notes: string;
}

const CATALOG = [
  {
    jurisdictionId: "FR",
    sourceId: "dila-legifrance-open-data",
    availability: "available_now",
    updateCadence: "daily",
    packStrategy: "signed_delta_pack",
    notes: "Textes LEGI officiels DILA/Légifrance, pack construit côté Praxia depuis bulk + deltas.",
  },
  {
    jurisdictionId: "FR",
    sourceId: "legifrance",
    availability: "available_now",
    updateCadence: "daily",
    packStrategy: "live_lookup_only",
    notes: "PISTE sert aux vérifications ciblées côté builder/outillage, jamais avec les faits client.",
  },
  {
    jurisdictionId: "FR",
    sourceId: "judilibre",
    availability: "available_now",
    updateCadence: "daily",
    packStrategy: "signed_delta_pack",
    notes: "API PISTE officielle intégrée côté builder via export par lots; l'app ne l'annonce que si un pack signé l'installe.",
  },
  {
    jurisdictionId: "FR",
    sourceId: "conseil-etat",
    availability: "planned",
    updateCadence: "daily",
    packStrategy: "signed_delta_pack",
    notes: "À intégrer après validation du flux officiel jurisprudence administrative.",
  },
  {
    jurisdictionId: "CA-FED",
    sourceId: "justice-laws-ca",
    availability: "planned",
    updateCadence: "biweekly",
    packStrategy: "signed_bulk_pack",
    notes: "Lois et règlements fédéraux consolidés bilingues. À packager depuis XML officiel Justice Canada.",
  },
  {
    jurisdictionId: "CA-QC",
    sourceId: "legisquebec",
    availability: "requires_license",
    updateCadence: "monthly",
    packStrategy: "signed_bulk_pack",
    notes: "À activer après clarification licence/API Publications du Québec.",
  },
  {
    jurisdictionId: "US-FED",
    sourceId: "federal-register",
    availability: "planned",
    updateCadence: "daily",
    packStrategy: "signed_delta_pack",
    notes: "Veille quotidienne des règles, notices et presidential documents.",
  },
  {
    jurisdictionId: "US-FED",
    sourceId: "congress",
    availability: "planned",
    updateCadence: "daily",
    packStrategy: "live_lookup_only",
    notes: "Nécessite clé data.gov pour Congress.gov API.",
  },
  {
    jurisdictionId: "US-CA",
    sourceId: "california-leginfo",
    availability: "planned",
    updateCadence: "daily",
    packStrategy: "signed_delta_pack",
    notes: "À intégrer après adaptateur officiel Californie.",
  },
  {
    jurisdictionId: "US-NY",
    sourceId: "ny-senate",
    availability: "planned",
    updateCadence: "daily",
    packStrategy: "signed_delta_pack",
    notes: "À intégrer après adaptateur officiel New York.",
  },
] as const satisfies readonly Omit<
  LegalSourceCatalogEntry,
  "label" | "trust" | "kinds" | "requiresApiKey" | "officialUrl"
>[];

export function listLegalSourceCatalog(): LegalSourceCatalogEntry[] {
  return listJurisdictionProfiles().flatMap((profile) =>
    profile.sources.flatMap((source) => {
      const configured = CATALOG.find((entry) => entry.jurisdictionId === profile.id && entry.sourceId === source.id);
      if (!configured) return [];
      return {
        ...configured,
        label: source.label,
        trust: source.trust,
        kinds: source.kinds,
        requiresApiKey: source.requiresApiKey,
        officialUrl: source.baseUrl,
      };
    }),
  );
}

export function listLegalSourceCatalogForJurisdiction(jurisdictionId: JurisdictionId): LegalSourceCatalogEntry[] {
  getJurisdictionProfile(jurisdictionId);
  return listLegalSourceCatalog().filter((entry) => entry.jurisdictionId === jurisdictionId);
}
