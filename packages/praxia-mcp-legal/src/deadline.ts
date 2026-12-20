const MOIS_FR = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

export function computeDeadline(startISO: string, days: number): { echeance: string; libelle: string } {
  const start = new Date(`${startISO}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) throw new Error(`Date de départ invalide: ${startISO}`);
  if (!Number.isInteger(days)) throw new Error(`Nombre de jours invalide: ${days}`);
  const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  const echeance = end.toISOString().slice(0, 10);
  const libelle = `${end.getUTCDate()} ${MOIS_FR[end.getUTCMonth()]} ${end.getUTCFullYear()}`;
  return { echeance, libelle };
}
