// Émetteurs de notifications déclenchés par des événements serveur internes
// (pas d'appel HTTP entrant). Best-effort : no-op si le store est absent.
import type { NotificationStore } from "../../../../persistence/notification-store.js";

/**
 * Notifie qu'une pièce de dossier est prête (ou illisible), en nommant la pièce et l'affaire.
 * Branché sur le callback `onProgress` de l'IngestionWorker. Seuls les statuts
 * terminaux (`indexed`/`failed`) produisent une notification ; les statuts
 * intermédiaires (converting/chunking/indexing) sont ignorés. Dédupliqué par
 * document pour ne pas spammer en cas de reprise.
 */
export function emitIngestionNotification(
  notifications: NotificationStore | null | undefined,
  args: {
    cabinet_id: string;
    caseId: string;
    caseReference: string;
    originalName: string;
    documentId: string;
    status: string;
    /** Pièce indexée mais sans texte lisible (scan sans OCR utile, fichier vide). */
    emptyText?: boolean;
  },
): void {
  if (!notifications) return;
  if (args.status === "indexed" && args.emptyText === true) {
    notifications.create({
      cabinet_id: args.cabinet_id,
      type: "system",
      severity: "warning",
      title: `${args.originalName} : aucun texte lisible`,
      body: `Affaire ${args.caseReference} · document scanné ? L'assistant ne peut pas le lire.`,
      related_entity_type: "case_document",
      related_entity_id: args.documentId,
      action_url: `#/cases/${args.caseId}/pieces`,
      dedup_key: `doc-empty:${args.documentId}`,
    });
  } else if (args.status === "indexed") {
    notifications.create({
      cabinet_id: args.cabinet_id,
      type: "system",
      severity: "info",
      title: `${args.originalName} est prête`,
      body: `Affaire ${args.caseReference} · l'assistant peut maintenant la lire.`,
      related_entity_type: "case_document",
      related_entity_id: args.documentId,
      action_url: `#/cases/${args.caseId}/pieces`,
      dedup_key: `doc-indexed:${args.documentId}`,
    });
  } else if (args.status === "failed") {
    notifications.create({
      cabinet_id: args.cabinet_id,
      type: "system",
      severity: "warning",
      title: `${args.originalName} : lecture impossible`,
      body: `Affaire ${args.caseReference} · Réessayez depuis l'onglet Pièces.`,
      related_entity_type: "case_document",
      related_entity_id: args.documentId,
      action_url: `#/cases/${args.caseId}/pieces`,
      dedup_key: `doc-failed:${args.documentId}`,
    });
  }
}
