// Sources de la bibliothèque en ligne affichées à l'accueil : seulement celles que `/health` dit servies, avec leur
// titre public (catalogue de l'app : le serveur n'en publie pas), leur date et leur nombre de documents. Rien d'inventé.
import type { LegalApiHealthResult } from "../praxia-bridge.d";
import { SOURCE_CATALOG, indexSources } from "./legal-api-status";
import { formatDateFr } from "./format-date-fr";

export interface LibrarySource {
  key: string;
  label: string;
  /** Date la plus récente des sources servies de la ligne ; `null` si le serveur ne la donne pas. */
  lastUpdate: string | null;
  /** Total des documents ; `null` si une source servie ne le donne pas. */
  documents: string | null;
}

const NUMBER_FR = new Intl.NumberFormat("fr-FR");
const formatCount = (n: number): string => NUMBER_FR.format(n).replace(/[\u202f\u00a0]/g, " ");

export function librarySourcesOf(result: LegalApiHealthResult | null): LibrarySource[] {
  if (result?.kind !== "ok" || result.health.sources === null) return [];
  const byId = indexSources(result.health.sources);
  const out: LibrarySource[] = [];
  for (const src of SOURCE_CATALOG) {
    const served = src.ids.map((id) => byId.get(id)).filter((m) => m !== undefined && m.served !== false);
    if (served.length === 0) continue;
    const dates = served.map((m) => m!.lastUpdate).filter((d): d is string => d !== null);
    const latest = dates.length > 0 ? dates.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b)) : null;
    const counts = served.map((m) => m!.documents);
    const documents = counts.every((c): c is number => c !== null) ? formatCount(counts.reduce((a, b) => a + b, 0)) : null;
    out.push({ key: src.key, label: src.label, lastUpdate: latest ? formatDateFr(latest) : null, documents });
  }
  return out;
}
