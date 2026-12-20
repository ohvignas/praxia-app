// Date en toutes lettres pour les textes lus par l'agent (jamais d'ISO brut).
// Version serveur de `formatDateFr` du renderer (`lib/format-date-fr.ts`) :
// `@praxia/shared` est une coquille vide, aucun code n'est partagé entre les deux côtés.

const MONTHS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/** « 2027-01-19 » → « 19 janvier 2027 » (le 1er du mois : « 1er »). */
export function formatDateFr(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || !month) return isoDate;
  const day = Number(m[3]);
  return `${day === 1 ? "1er" : day} ${month} ${m[1]}`;
}
