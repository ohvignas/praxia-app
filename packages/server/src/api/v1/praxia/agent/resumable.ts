// resumable.ts — Reprise de stream agent. SÉMANTIQUE : le contexte vit dans le PROCESS
// serveur (enfant d'Electron). Il survit à un reload du renderer (le client se reconnecte
// via GET /v1/agent/chat/resume) et meurt au quit de l'app (store in-memory perdu =
// génération arrêtée). C'est exactement le comportement attendu.
//
// SPIKE (Task 1.0) : assistant-stream/resumable fournit un store in-memory + un contexte
// dont la tâche producteur continue d'avaler le flux après déconnexion HTTP (fan-out via
// store, pas de tee). Méthodes : run / resume / requireResume / status / delete.

import { createHash, randomUUID } from "node:crypto";

import {
  createResumableStreamContext,
  createInMemoryResumableStreamStore,
  type ResumableStreamContext,
} from "assistant-stream/resumable";

let _ctx: ResumableStreamContext | null = null;

/**
 * Singleton par process. Store in-memory (perdu au quit de l'app = stop de la génération).
 * BORNÉ EN MÉMOIRE : sans cap, chaque stream terminé garderait tous ses octets ~24 h →
 * fuite sur une longue session. On limite la rétention (TTL court : un reload reprend bien
 * dans ce délai ; au-delà, le client retombe sur l'historique persisté), le nombre de
 * streams gardés, et on balaie périodiquement (GC actif, pas seulement à l'accès).
 */
export function getResumableContext(): ResumableStreamContext {
  if (_ctx) return _ctx;
  const store = createInMemoryResumableStreamStore({
    defaultTtlMs: 10 * 60_000, // 10 min de rétention après le dernier accès
    maxStreams: 200, // borne dure du nombre de runs gardés (mono-utilisateur)
    gcIntervalMs: 60_000, // éviction périodique des entrées expirées
  });
  _ctx = createResumableStreamContext({ store });
  return _ctx;
}

/** Id de stream (un par requête de génération) : aléatoire, impossible à deviner à partir d'un autre. */
export function newStreamId(): string {
  return randomUUID();
}

/** Auteur d'un tour : seul lui peut l'arrêter ou le reprendre. */
/**
 * Auteur d'un tour : cabinet, utilisateur, et jeton qui l'a lancé. Le jeton compte : un poste Praxia Link
 * s'authentifie avec la même identité que l'hôte (`userId` 42, même cabinet, cf. `link-device-auth.ts`), et tous les
 * postes Link la partagent ; seul le jeton (pont local de l'hôte, jeton propre à chaque poste) distingue qui a lancé
 * le tour. Seule son empreinte est gardée en mémoire.
 */
export interface StreamOwner {
  cabinetId: string;
  userId: number;
  bearer: string | null;
}

interface StoredOwner {
  cabinetId: string;
  userId: number;
  credential: string;
}

const credentialOf = (bearer: string | null): string => createHash("sha256").update(bearer ?? "").digest("hex");

// Même borne que le store (200 tours) : au-delà, le plus ancien est oublié, et sa reprise répond 404.
const MAX_OWNERS = 200;
const owners = new Map<string, StoredOwner>();

export function rememberStreamOwner(streamId: string, owner: StreamOwner): void {
  owners.set(streamId, { cabinetId: owner.cabinetId, userId: owner.userId, credential: credentialOf(owner.bearer) });
  while (owners.size > MAX_OWNERS) {
    const oldest = owners.keys().next().value;
    if (oldest === undefined) break;
    owners.delete(oldest);
  }
}

/** Vrai seulement pour l'auteur du tour (même cabinet ET même utilisateur). */
export function isStreamOwner(streamId: string, who: StreamOwner): boolean {
  const owner = owners.get(streamId);
  return (
    owner !== undefined &&
    owner.cabinetId === who.cabinetId &&
    owner.userId === who.userId &&
    owner.credential === credentialOf(who.bearer)
  );
}

/** En-tête HTTP que le transport client lit pour mémoriser l'id de stream à reprendre. */
export const RESUMABLE_STREAM_ID_HEADER = "x-resumable-stream-id";
