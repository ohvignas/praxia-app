import type { NextFunction, Request, Response } from "express";

const PAIR_RATE_LIMIT = 5;
const PAIR_RATE_WINDOW_MS = 60_000;

/**
 * Plafond GLOBAL d'échecs d'appairage (toutes origines confondues), compté pour l'INVITATION
 * COURANTE seulement : au 20e échec, cette invitation est grillée et l'appairage verrouillé.
 * Ne dépend d'aucun en-tête ni d'aucune IP (la limite par IP seule se contourne via Tailscale).
 *
 * Le verrou n'a pas de durée : il tombe dès que l'hôte régénère une invitation (nouvelle
 * empreinte de jeton), que ce soit par le serveur (route réservée à l'hôte) ou par le bureau
 * (fichier d'état réécrit). Un attaquant anonyme ne peut donc pas fermer l'appairage pendant
 * une heure : il peut seulement griller une invitation, au prix de 20 requêtes (≥ 4 min avec
 * la limite par socket) et d'une trace `pair_rejected` × 20 dans le journal de l'hôte. Un poste
 * Link ne peut pas régénérer (403), donc ne peut pas lever le verrou.
 */
const PAIR_GLOBAL_FAILURE_LIMIT = 20;

interface RateBucket {
  count: number;
  resetAt: number;
}

const pairRateBuckets = new Map<string, RateBucket>();
/** Échecs de l'invitation courante (une seule clé : l'empreinte de l'invitation en cours). */
let inviteFailures: { inviteHash: string; count: number } | null = null;

export const LINK_PROXIED_HEADER = "x-praxia-link-proxied";

export function resetPairRateLimitForTests(): void {
  pairRateBuckets.clear();
  inviteFailures = null;
}

/** Enregistre un échec d'appairage (code invalide, preuve invalide…) contre l'invitation courante. */
export function recordPairFailure(inviteHash: string): void {
  if (inviteFailures?.inviteHash !== inviteHash) inviteFailures = { inviteHash, count: 0 };
  inviteFailures.count += 1;
}

/** Vrai si l'invitation courante a atteint le plafond d'échecs (une nouvelle invitation repart à zéro). */
export function isPairingLocked(inviteHash: string): boolean {
  return inviteFailures?.inviteHash === inviteHash && inviteFailures.count >= PAIR_GLOBAL_FAILURE_LIMIT;
}

/**
 * Adresse de la socket uniquement. On ne lit PLUS `x-praxia-link-client-ip` : rien ne
 * distingue la passerelle LAN de `tailscale serve` (les deux arrivent en boucle locale), et
 * un client du tailnet pouvait poser cet en-tête lui-même pour changer d'IP à chaque essai.
 * Conséquence assumée : les clients relayés partagent le compteur de la boucle locale.
 */
function clientIp(req: Request): string {
  return req.socket.remoteAddress || "unknown";
}

/** In-memory rate limit: 5 POST /v1/link/pair requests per socket address per minute. */
export function pairRateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  const ip = clientIp(req);
  const now = Date.now();
  let bucket = pairRateBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + PAIR_RATE_WINDOW_MS };
    pairRateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count > PAIR_RATE_LIMIT) {
    res.status(429).json({
      error: { message: "Too many pairing attempts", type: "rate_limit_error" },
    });
    return;
  }
  next();
}

export function getPairAttemptCountForTests(ip: string): number {
  return pairRateBuckets.get(ip)?.count ?? 0;
}
