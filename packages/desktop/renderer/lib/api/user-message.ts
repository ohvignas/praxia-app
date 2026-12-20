import { ApiError } from "./client";

/**
 * Message d'erreur pour l'avocat, à l'écran : jamais de code HTTP, d'adresse `/v1/…`, de « Failed to fetch » ni de
 * commande de développement. À utiliser partout à la place de `err.message`.
 */

const REPLI = "L'opération n'a pas abouti. Réessayez.";

export const MESSAGE_SERVICE_MUET =
  "Le service de Praxia ne répond pas sur ce poste. Réessayez dans un instant ; si le problème persiste, redémarrez l'application.";

/**
 * Une phrase rédigée en français pour l'écran : commence par une majuscule, finit par une ponctuation, porte une marque
 * du français (accent ou mot courant) et aucun identifiant technique (`snake_case`, chemin `/v1`, code HTTP accolé à
 * un libellé). Les messages du serveur mêlent des phrases (« Client introuvable. ») et des identifiants ou de l'anglais
 * (« case not found », « Agent store unavailable (encrypted database not mounted) ») : seules les premières passent.
 */
export function estPhraseLisible(text: string | undefined): text is string {
  if (!text) return false;
  const t = text.trim();
  return (
    /^[A-ZÀ-ÖØ-Þ«]/.test(t) &&
    /[.!?»]$/.test(t) &&
    /\s/.test(t) &&
    /[à-ÿ]|\b(?:le|la|les|de|du|des|un|une|est|pas|ce|cette|ou|et|introuvable|impossible|indisponible|invalide)\b|\b[nldcsj]'/i.test(t) &&
    !/\b[a-z]+_[a-z_]+\b|\/v1\b|\bHTTP\b|fetch|token|backend|pnpm/i.test(t) &&
    // Code HTTP : en tête, ou accolé à un libellé anglais (« 500 Internal… », « 404 for /… »), pas « 500 caractères ».
    !/^[45]\d\d\b|\b[45]\d\d (?:[A-Z]|for\b)/.test(t)
  );
}

/** Délai dépassé (`AbortSignal.timeout`). Une annulation voulue (`AbortError`) n'en est pas un. */
export function estHorsDelai(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === "TimeoutError";
}

/** Erreur réseau levée par `fetch` (service local injoignable) ; pas une erreur de programmation (`TypeError` aussi). */
export function estServiceMuet(err: unknown): boolean {
  return err instanceof TypeError && /fetch|network|load failed/i.test(err.message);
}

/** Délai d'attente pour l'écran (« 30 secondes », « 2 minutes », « une heure »). Même règle côté serveur. */
export function delaiEnClair(seconds: number): string {
  if (seconds >= 3600) {
    const heures = Math.ceil(seconds / 3600);
    return heures === 1 ? "une heure" : `${heures} heures`;
  }
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return minutes === 1 ? "une minute" : `${minutes} minutes`;
  }
  return seconds <= 1 ? "1 seconde" : `${seconds} secondes`;
}

/** Enveloppe d'un refus du processus principal (`ipcRenderer.invoke`) : retirée avant de juger la phrase. */
const ENVELOPPE_IPC = /^Error invoking remote method '[^']*': /;
/** Nom de classe laissé par l'IPC après l'enveloppe (« Error: », « TypeError: »). */
const CLASSE_IPC = /^[A-Za-z]*Error: /;

export function messageUtilisateur(err: unknown, repli: string = REPLI): string {
  if (estServiceMuet(err)) return MESSAGE_SERVICE_MUET;
  if (estHorsDelai(err)) return "Le délai de réponse est dépassé. Réessayez.";
  if (err instanceof ApiError) {
    if (estPhraseLisible(err.serverMessage)) return err.serverMessage.trim();
    if (err.status === 401) return "La session de Praxia a expiré sur ce poste. Fermez puis rouvrez l'application.";
    if (err.status === 403) return "Cette action n'est pas autorisée sur ce poste.";
    if (err.status === 404) return "Élément introuvable : il a peut-être été supprimé.";
    if (err.status === 409) return "Cette modification entre en conflit avec une autre. Rechargez la page, puis réessayez.";
    if (err.status === 413) return "Le fichier est trop volumineux.";
    if (err.status === 429) {
      const attente = err.retryAfterSeconds !== undefined ? `dans ${delaiEnClair(err.retryAfterSeconds)}` : "dans un instant";
      return `Trop de demandes en peu de temps. Réessayez ${attente}.`;
    }
    if (err.status >= 500) return "Praxia a rencontré un problème. Réessayez dans un instant.";
    return repli;
  }
  if (err instanceof Error && ENVELOPPE_IPC.test(err.message)) {
    return messageUtilisateur(new Error(err.message.replace(ENVELOPPE_IPC, "").replace(CLASSE_IPC, "")), repli);
  }
  if (err instanceof Error && estPhraseLisible(err.message)) return err.message.trim();
  return repli;
}
