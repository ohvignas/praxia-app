import { JurisdictionProfileSchema, type JurisdictionId, type JurisdictionProfile } from "./types.js";

const PROFILES = [
  {
    id: "FR",
    country: "FR",
    label: "France",
    defaultLanguage: "fr",
    sources: [
      {
        id: "dila-legifrance-open-data",
        label: "DILA Légifrance Open Data LEGI",
        domain: "echanges.dila.gouv.fr",
        baseUrl: "https://echanges.dila.gouv.fr/OPENDATA/LEGI",
        kinds: ["statute", "regulation"],
        trust: "official",
        requiresApiKey: false,
      },
      {
        id: "legifrance",
        label: "Legifrance API PISTE",
        domain: "api.piste.gouv.fr",
        baseUrl: "https://api.piste.gouv.fr",
        kinds: ["statute", "regulation"],
        trust: "official",
        requiresApiKey: true,
      },
      {
        id: "judilibre",
        label: "Judilibre",
        domain: "api.courdecassation.fr",
        baseUrl: "https://api.courdecassation.fr",
        kinds: ["case_law"],
        trust: "official",
        requiresApiKey: false,
      },
      {
        id: "conseil-etat",
        label: "Conseil d'Etat ArianeWeb",
        domain: "conseil-etat.fr",
        baseUrl: "https://www.conseil-etat.fr",
        kinds: ["case_law"],
        trust: "official",
        requiresApiKey: false,
      },
    ],
  },
  {
    id: "CA-FED",
    country: "CA",
    region: "FED",
    label: "Canada federal",
    defaultLanguage: "en",
    sources: [
      {
        id: "justice-laws-ca",
        label: "Justice Laws Website",
        domain: "laws-lois.justice.gc.ca",
        baseUrl: "https://laws-lois.justice.gc.ca",
        kinds: ["statute", "regulation"],
        trust: "official",
        requiresApiKey: false,
      },
    ],
  },
  {
    id: "CA-QC",
    country: "CA",
    region: "QC",
    label: "Canada - Quebec",
    defaultLanguage: "fr",
    sources: [
      {
        id: "legisquebec",
        label: "LegisQuebec",
        domain: "legisquebec.gouv.qc.ca",
        baseUrl: "https://www.legisquebec.gouv.qc.ca",
        kinds: ["statute", "regulation"],
        trust: "official",
        requiresApiKey: false,
      },
    ],
  },
  {
    id: "US-FED",
    country: "US",
    region: "FED",
    label: "United States federal",
    defaultLanguage: "en",
    sources: [
      {
        id: "federal-register",
        label: "Federal Register",
        domain: "www.federalregister.gov",
        baseUrl: "https://www.federalregister.gov",
        kinds: ["regulation"],
        trust: "official",
        requiresApiKey: false,
      },
      {
        id: "congress",
        label: "Congress.gov",
        domain: "api.congress.gov",
        baseUrl: "https://api.congress.gov",
        kinds: ["statute"],
        trust: "official",
        requiresApiKey: true,
      },
    ],
  },
  {
    id: "US-CA",
    country: "US",
    region: "CA",
    label: "United States - California",
    defaultLanguage: "en",
    sources: [
      {
        id: "california-leginfo",
        label: "California Legislative Information",
        domain: "leginfo.legislature.ca.gov",
        baseUrl: "https://leginfo.legislature.ca.gov",
        kinds: ["statute"],
        trust: "official",
        requiresApiKey: false,
      },
    ],
  },
  {
    id: "US-NY",
    country: "US",
    region: "NY",
    label: "United States - New York",
    defaultLanguage: "en",
    sources: [
      {
        id: "ny-senate",
        label: "New York State Senate Open Legislation",
        domain: "www.nysenate.gov",
        baseUrl: "https://www.nysenate.gov",
        kinds: ["statute"],
        trust: "official",
        requiresApiKey: false,
      },
    ],
  },
] satisfies readonly JurisdictionProfile[];

const PARSED_PROFILES = PROFILES.map((profile) => JurisdictionProfileSchema.parse(profile));

export function listJurisdictionProfiles(): readonly JurisdictionProfile[] {
  return PARSED_PROFILES;
}

export function getJurisdictionProfile(id: JurisdictionId): JurisdictionProfile {
  const profile = PARSED_PROFILES.find((entry) => entry.id === id);
  if (!profile) throw new Error(`unsupported jurisdiction: ${id}`);
  return profile;
}
