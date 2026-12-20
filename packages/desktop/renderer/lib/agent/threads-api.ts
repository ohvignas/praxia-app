import { apiFetch } from "@/lib/api/client";

/**
 * Client REST des fils de conversation de l'agent (backend local chiffré).
 * Adossé aux routes `/v1/agent/threads` (Phase 1). L'auth + l'URL de base sont
 * injectées par `apiFetch`. Le scope cabinet est appliqué côté serveur ; `caseId`
 * présent = portée dossier, absent = portée cabinet (`case_id IS NULL`).
 */

export type ThreadStatus = "regular" | "archived";

/** Métadonnées d'un fil renvoyées par le backend. */
export interface ThreadView {
  id: string;
  title: string;
  status: ThreadStatus;
  pinned: boolean;
  updated_at: string;
}

/** Une ligne message stockée : `content` = JSON (string) du message encodé. */
export interface StoredMessage {
  id: string;
  parent_id: string | null;
  format: string;
  content: string;
}

/** Liste les fils du scope courant (cabinet ou dossier). Triés épinglés d'abord. */
export const listThreads = (caseId?: string) =>
  apiFetch<{ data: ThreadView[] }>(
    `/v1/agent/threads${caseId ? `?caseId=${encodeURIComponent(caseId)}` : ""}`,
  );

/** Crée la ligne de fil avec l'id fourni (idempotent côté usage : 1 appel par fil). */
export const createThread = (id: string, caseId?: string) =>
  apiFetch<ThreadView>("/v1/agent/threads", {
    method: "POST",
    body: JSON.stringify({ id, ...(caseId ? { caseId } : {}) }),
  });

/** Métadonnées d'un fil (404 si autre cabinet). */
export const getThread = (id: string) =>
  apiFetch<ThreadView>(`/v1/agent/threads/${encodeURIComponent(id)}`);

/** Met à jour titre / statut / épingle. Champs absents = inchangés. */
export const patchThread = (
  id: string,
  body: { title?: string; status?: ThreadStatus; pinned?: boolean },
) =>
  apiFetch<ThreadView>(`/v1/agent/threads/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });

/**
 * Demande au serveur un titre généré par le LLM local depuis le 1er échange.
 * Le serveur retombe sur la troncature si le modèle est indisponible (jamais d'erreur dure).
 */
export const generateThreadTitle = (
  threadId: string,
  turns: { role: "user" | "assistant"; text: string }[],
) =>
  apiFetch<ThreadView>(`/v1/agent/threads/${encodeURIComponent(threadId)}/title`, {
    method: "POST",
    body: JSON.stringify({ turns }),
  });

/** Supprime le fil et ses messages (cascade côté serveur). */
export const deleteThread = (id: string) =>
  apiFetch<{ removed: true }>(`/v1/agent/threads/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

/** Messages d'un fil, du plus ancien au plus récent. */
export const listMessages = (threadId: string) =>
  apiFetch<{ data: StoredMessage[] }>(
    `/v1/agent/threads/${encodeURIComponent(threadId)}/messages`,
  );

/** Résumé glissant du fil (compaction de contexte). `null` si aucun résumé disponible. */
export const getThreadSummary = (id: string) =>
  apiFetch<{ summary: string | null }>(
    `/v1/agent/threads/${encodeURIComponent(id)}/summary`,
  );

/** Ajoute un message au fil. `content` = JSON (string) du message encodé. */
export const appendMessage = (threadId: string, body: StoredMessage) =>
  apiFetch<{ ok: true }>(
    `/v1/agent/threads/${encodeURIComponent(threadId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );

/** Pose (positive/negative) ou efface (null) le feedback 👍👎 d'un message. */
export const setMessageFeedback = (
  threadId: string,
  messageId: string,
  feedback: "positive" | "negative" | null,
) =>
  apiFetch<{ id: string; feedback: string | null }>(
    `/v1/agent/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/feedback`,
    {
      method: "POST",
      body: JSON.stringify({ feedback }),
    },
  );
