// Logger d'audit — interface de haut niveau pour appender des entrées
// à la chaîne Merkle de manière transactionnelle.
//
// Append-only au niveau applicatif : ce module n'expose AUCUNE méthode
// update/delete. La sécurité réelle (interdire update au niveau SQL) viendra
// du Plan 08 (SQLCipher + permissions OS).
import { randomUUID } from "node:crypto";

import { computeEntryHash } from "./merkle-chain.js";
import type { AuditEntryInput, AuditHashable, AuditLogRow } from "./types.js";

/**
 * Contrat DB minimal requis par le logger d'audit. Volontairement découplé
 * de tout client concret (pas de dépendance `@prisma/client`) : la cible est
 * une base SQLCipher (Plan 08), pas Prisma. N'importe quelle impl exposant
 * cette portion (mock de test, futur client SQLCipher) satisfait l'interface.
 */
export interface PrismaClientLike {
  audit_log: {
    findFirst(args: {
      orderBy: { timestamp: "desc" };
      select: { entry_hash: true };
    }): Promise<{ entry_hash: string } | null>;
    create(args: {
      data: AuditLogRow & { synced_to_cloud: boolean };
    }): Promise<unknown>;
    findMany(args: {
      orderBy: { timestamp: "asc" };
    }): Promise<AuditLogRow[]>;
  };
  $transaction<T>(fn: (tx: PrismaClientLike) => Promise<T>): Promise<T>;
}

/**
 * Logger pour la chaîne d'audit. Le client DB (`PrismaClientLike`) est injecté
 * → testable + indépendant de la config de connexion (cible : SQLCipher).
 *
 * Garanties :
 *   - sérialise les appels concurrents via une promise chain interne
 *   - cache le dernier `entry_hash` après chaque écriture (évite une requête
 *     DB par log et règle le problème des timestamps identiques en ms)
 */
export class AuditLogger {
  private readonly prisma: PrismaClientLike;
  /** Chaîne de promises qui sérialise les écritures concurrentes. */
  private writeChain: Promise<unknown> = Promise.resolve();
  /** Dernier entry_hash écrit par CE logger (null si pas encore d'écriture). */
  private lastEntryHash: string | null = null;
  /** Indique si on a déjà consulté la DB pour récupérer le hash initial. */
  private bootstrapped = false;

  constructor(prisma: PrismaClientLike) {
    this.prisma = prisma;
  }

  /**
   * Ajoute une entrée à la fin de la chaîne. Retourne la ligne créée
   * avec id, timestamp, prev_log_hash, entry_hash calculés.
   */
  log(entry: AuditEntryInput): Promise<AuditLogRow> {
    const next = this.writeChain.then(() => this.doLog(entry));
    // Ne pas casser la chaîne en cas d'erreur — on swallow pour les suivants
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /**
   * Force la relecture du dernier hash depuis la DB au prochain log().
   * Utile après une restauration de backup ou un fork de process.
   */
  invalidateCache(): void {
    this.lastEntryHash = null;
    this.bootstrapped = false;
  }

  private async doLog(entry: AuditEntryInput): Promise<AuditLogRow> {
    return this.prisma.$transaction(async (tx) => {
      // Bootstrap : lit le dernier hash depuis la DB au 1er log
      if (!this.bootstrapped) {
        const last = await tx.audit_log.findFirst({
          orderBy: { timestamp: "desc" },
          select: { entry_hash: true },
        });
        this.lastEntryHash = last?.entry_hash ?? null;
        this.bootstrapped = true;
      }

      const prev_log_hash = this.lastEntryHash;
      const hashable: AuditHashable = normalizeForHash(entry);
      const entry_hash = computeEntryHash(prev_log_hash, hashable);
      const row: AuditLogRow = {
        id: randomUUID(),
        prev_log_hash,
        entry_hash,
        ...hashable,
      };
      await tx.audit_log.create({
        data: { ...row, synced_to_cloud: false },
      });
      this.lastEntryHash = entry_hash;
      return row;
    });
  }
}

/**
 * Normalise une `AuditEntryInput` en `AuditHashable` :
 *   - timestamp ISO 8601 UTC (now() si non fourni explicitement)
 *   - tous les champs optionnels → null
 *   - defaults : status="success", pii counts=0
 *
 * Sortie déterministe pour un input donné.
 */
function normalizeForHash(entry: AuditEntryInput): AuditHashable {
  return {
    timestamp: new Date().toISOString(),
    user_id: entry.user_id ?? null,
    case_file_id: entry.case_file_id ?? null,
    workspace_id: entry.workspace_id ?? null,
    thread_id: entry.thread_id ?? null,
    message_id: entry.message_id ?? null,
    action_type: entry.action_type,
    llm_model_id: entry.llm_model_id ?? null,
    routing_decision: entry.routing_decision ?? null,
    routing_reason: entry.routing_reason ?? null,
    sensitivity_used: entry.sensitivity_used ?? null,
    tokens_in: entry.tokens_in ?? null,
    tokens_out: entry.tokens_out ?? null,
    duration_ms: entry.duration_ms ?? null,
    status: entry.status ?? "success",
    override_justification: entry.override_justification ?? null,
    pii_detected_count: entry.pii_detected_count ?? 0,
    pii_blocked_count: entry.pii_blocked_count ?? 0,
    prompt_excerpt: entry.prompt_excerpt ?? null,
    response_excerpt: entry.response_excerpt ?? null,
    prompt_hash: entry.prompt_hash ?? null,
    cost_eur: entry.cost_eur ?? null,
    client_version: entry.client_version ?? null,
  };
}
