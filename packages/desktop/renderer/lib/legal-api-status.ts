// Logique PURE du panneau « Bibliothèque juridique » en ligne (ADR-033) : état de connexion,
// pack servi, sources. Règle : une donnée absente s'affiche « en préparation », jamais un chiffre inventé.
// Une source que la base signée servie ne contient pas s'affiche « non servie » (refusée à la fabrication,
// ou pas encore publiée) : ce n'est pas « en préparation », la recherche ne la couvre pas aujourd'hui.

import type { LegalApiHealthResult, LegalApiSourceStatus } from "../praxia-bridge.d";
import { formatDateFr } from "./format-date-fr";
import { formatPercent } from "../../electron/format-units";

/** Rafraîchissement de l'état (le serveur peut dormir ; un appel par minute suffit). */
export const LEGAL_API_POLL_MS = 60_000;

export const PENDING = "en préparation";
/** Source absente de la base signée servie : la recherche ne la couvre pas. */
export const NOT_SERVED = "non servie";
/** Source servie et datée dont le serveur ne publie pas (encore) la couverture. */
export const NOT_MEASURED = "non mesurée";

export type ConnectionState = "checking" | "connected" | "starting" | "offline" | "error";
export type ConnectionTone = "success" | "warning" | "error" | "muted";

export interface Connection {
  state: ConnectionState;
  label: string;
  tone: ConnectionTone;
  detail: string;
}

export function connectionOf(result: LegalApiHealthResult | null): Connection {
  if (result === null) {
    return { state: "checking", label: "Vérification…", tone: "muted", detail: "Connexion au serveur juridique en cours." };
  }
  if (result.kind === "offline") {
    return {
      state: "offline",
      label: "Hors ligne",
      tone: "muted",
      detail: "Le serveur juridique est injoignable. Vérifiez votre connexion : la recherche juridique reprendra dès son retour.",
    };
  }
  if (result.kind === "error") {
    if (result.reason === "disabled") {
      return {
        state: "error",
        label: "Désactivée",
        tone: "error",
        detail: "La recherche juridique en ligne est désactivée sur ce poste.",
      };
    }
    return {
      state: "error",
      label: "Erreur",
      tone: "error",
      detail: "Le serveur juridique a répondu de façon inattendue. Nouvel essai automatique dans une minute.",
    };
  }
  const { health } = result;
  if (health.ok && health.phase === "ready") {
    return { state: "connected", label: "Connecté", tone: "success", detail: "La recherche juridique interroge le serveur en ligne." };
  }
  if (health.phase === "loading" || health.phase === "starting") {
    return {
      state: "starting",
      label: "Démarrage",
      tone: "warning",
      detail: "Le serveur juridique charge sa base. La recherche sera disponible dans quelques instants.",
    };
  }
  return {
    state: "error",
    label: "Erreur",
    tone: "error",
    detail: "Le serveur juridique ne sert pas de base pour le moment. Nouvel essai automatique dans une minute.",
  };
}

export interface ServedPack {
  version: string | null;
  updatedOn: string | null;
  documents: string | null;
}

const NUMBER_FR = new Intl.NumberFormat("fr-FR");
/** Espaces fines/insécables de `Intl` → espace simple (affichage et tests stables). */
const formatCount = (n: number): string => NUMBER_FR.format(n).replace(/[\u202f\u00a0]/g, " ");

export function servedPackOf(result: LegalApiHealthResult | null): ServedPack {
  if (result?.kind !== "ok") return { version: null, updatedOn: null, documents: null };
  const h = result.health;
  return {
    version: h.baseVersion,
    updatedOn: h.builtAt ? formatDateFr(h.builtAt) : null,
    documents: h.docCount !== null ? `${formatCount(h.docCount)} documents` : null,
  };
}

/**
 * Une ligne du panneau = une famille de sources. Les identifiants sont ceux des clés de `status/sources.json` et des
 * partitions du manifeste, c'est-à-dire les `adapterSourceId` du registre `praxia-legal-server-index` (LEGI en vigueur
 * et LEGI historique y sont une seule source : `dila-legifrance-open-data`).
 */
export interface CatalogSource {
  key: string;
  label: string;
  ids: readonly string[];
}

export const SOURCE_CATALOG: readonly CatalogSource[] = [
  { key: "legi", label: "LEGI — codes, lois et règlements", ids: ["dila-legifrance-open-data"] },
  { key: "kali", label: "KALI — conventions collectives", ids: ["kali"] },
  { key: "constit", label: "CONSTIT — Conseil constitutionnel", ids: ["constit", "constit-legifrance"] },
  { key: "judilibre", label: "Judilibre — Cour de cassation et juridictions judiciaires", ids: ["judilibre", "judilibre-cc", "judilibre-ca", "judilibre-tj", "judilibre-tcom"] },
  { key: "jade", label: "JADE — jurisprudence administrative (DILA)", ids: ["jade"] },
  { key: "justice-admin", label: "Justice administrative — Conseil d'État, CAA, TA", ids: ["justice-admin-ce", "justice-admin-caa", "justice-admin-ta"] },
  { key: "qe-an", label: "Questions écrites — Assemblée nationale", ids: ["qe-an"] },
  { key: "qe-senat", label: "Questions écrites — Sénat", ids: ["qe-senat"] },
  { key: "debats", label: "Débats parlementaires", ids: ["dila-debats", "debats-an", "debats-senat"] },
  { key: "bofip", label: "BOFiP — doctrine fiscale", ids: ["bofip"] },
  {
    key: "dila",
    label: "Fonds DILA — JORF, CASS, INCA, CAPP, BOCC, ACCO, CNIL, circulaires, DOLE",
    ids: ["dila-jorf", "dila-cass", "dila-inca", "dila-capp", "dila-bocc", "dila-acco", "dila-cnil", "dila-circulaires", "dila-dole"],
  },
];

/** Anciens identifiants (ids du registre) encore émis par un serveur de préversion : ramenés à l'identifiant servi. */
const SOURCE_ID_ALIASES: Readonly<Record<string, string>> = {
  legi: "dila-legifrance-open-data",
  "legi-historique": "dila-legifrance-open-data",
};

export type SourceRowState = "ready" | "pending" | "partial" | "not-served";

export interface SourceRow {
  key: string;
  label: string;
  coverage: string;
  lastUpdate: string;
  /**
   * `ready` : toutes les sources de la ligne sont servies et datées. `partial` : une partie seulement est servie.
   * `not-served` : aucune n'est dans la base servie. `pending` : le serveur ne permet pas encore de le dire.
   */
  state: SourceRowState;
  /** Précision affichée sous le libellé (ligne partielle ou non servie) ; `null` sinon. */
  note: string | null;
  /** Raccourci de `state === "ready"`. */
  ready: boolean;
}

/** Index LEGI de démarrage servi sans fichier d'état : il ne date que la ligne LEGI. */
const FALLBACK_KIND_TO_ROW: Readonly<Record<string, string>> = { "dila-legi": "legi" };

export function indexSources(sources: readonly LegalApiSourceStatus[]): Map<string, LegalApiSourceStatus> {
  const byId = new Map<string, LegalApiSourceStatus>();
  // L'identifiant servi l'emporte toujours sur un ancien identifiant ramené au même nom.
  for (const s of sources) {
    const alias = SOURCE_ID_ALIASES[s.id];
    if (alias !== undefined && !byId.has(alias)) byId.set(alias, { ...s, id: alias });
  }
  for (const s of sources) {
    if (SOURCE_ID_ALIASES[s.id] === undefined) byId.set(s.id, s);
  }
  return byId;
}

export function buildSourceRows(result: LegalApiHealthResult | null): SourceRow[] {
  const health = result?.kind === "ok" ? result.health : null;
  const list = health?.sources ?? [];
  const byId = indexSources(list);
  // Le serveur dit quelles sources sont dans la base signée : une source qu'il ne cite pas n'est alors pas servie.
  const manifestAware = list.some((s) => s.served !== null);
  const fallbackRow = health && health.sources === null && health.sourceKind ? FALLBACK_KIND_TO_ROW[health.sourceKind] : undefined;

  return SOURCE_CATALOG.map((src) => {
    const members = src.ids.map((id) => byId.get(id));
    // Non servie : source que le serveur ne cite pas, ou qu'il dit absente. `served: null` reste « inconnu ».
    const notServed = (m: LegalApiSourceStatus | undefined): boolean => m === undefined || m.served === false;
    const servedCount = manifestAware ? members.filter((m) => !notServed(m)).length : members.length;

    if (manifestAware && servedCount === 0) {
      return {
        key: src.key,
        label: src.label,
        coverage: NOT_SERVED,
        lastUpdate: NOT_SERVED,
        state: "not-served" as const,
        note: "Absente de la base servie : la recherche ne la couvre pas pour le moment.",
        ready: false,
      };
    }

    // Sources prises en compte : celles servies quand le serveur le dit, sinon toutes celles de la ligne.
    const active = manifestAware ? members.filter((m) => !notServed(m)) : members;
    const known = active.every((m): m is LegalApiSourceStatus => m !== undefined);
    const dates = known ? active.map((m) => m.lastUpdate) : [];
    const percents = known ? active.map((m) => m.coveragePercent) : [];

    let lastUpdate = PENDING;
    if (known && dates.every((d): d is string => d !== null)) {
      const oldest = dates.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b));
      lastUpdate = formatDateFr(oldest);
    } else if (fallbackRow === src.key && health?.builtAt) {
      lastUpdate = formatDateFr(health.builtAt);
    }

    let coverage = PENDING;
    if (known && percents.every((p): p is number => p !== null)) {
      // Minimum des sources de la ligne (comme la date la plus ancienne) : jamais surestimée.
      coverage = formatPercent(Math.min(...percents));
    } else if (known && lastUpdate !== PENDING) {
      coverage = NOT_MEASURED;
    }

    const partial = manifestAware && servedCount < members.length;
    const dated = known && lastUpdate !== PENDING && active.every((m) => !manifestAware || m?.served === true);
    const state: SourceRowState = partial ? "partial" : dated ? "ready" : "pending";
    return {
      key: src.key,
      label: src.label,
      coverage,
      lastUpdate,
      state,
      note: partial ? `${servedCount} fonds sur ${members.length} servis ; les autres sont absents de la base servie.` : null,
      ready: state === "ready",
    };
  });
}

export interface Jurisdiction {
  id: string;
  label: string;
  flag: string;
  /** Servie par le serveur juridique en ligne. */
  online: boolean;
}

/** Liste prévue ; seules les juridictions `online` s'affichent. Québec et les autres pays viendront ensuite. */
export const JURISDICTIONS: readonly Jurisdiction[] = [
  { id: "FR", label: "France", flag: "🇫🇷", online: true },
  { id: "CA-QC", label: "Québec", flag: "🇨🇦", online: false },
  { id: "CA-FED", label: "Canada (fédéral)", flag: "🇨🇦", online: false },
  { id: "BE", label: "Belgique", flag: "🇧🇪", online: false },
  { id: "CH", label: "Suisse", flag: "🇨🇭", online: false },
  { id: "LU", label: "Luxembourg", flag: "🇱🇺", online: false },
];

export function onlineJurisdictions(): Jurisdiction[] {
  return JURISDICTIONS.filter((j) => j.online);
}

/**
 * La bibliothèque juridique en ligne est-elle en service sur ce poste ? Oui sauf si l'exploitant l'a désactivée
 * (`reason: "disabled"`). Hors connexion ou serveur en panne, elle reste « en service » : l'app ne retombe jamais sur
 * un pack local (décision « serveur seul »).
 */
export function onlineLibraryInService(result: LegalApiHealthResult): boolean {
  return !(result.kind === "error" && result.reason === "disabled");
}
