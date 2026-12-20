import type {
  RemoteThreadListAdapter,
  ThreadMessage,
} from "@assistant-ui/react";
import { createAssistantStream } from "assistant-stream";
import {
  createThread,
  deleteThread,
  generateThreadTitle,
  getThread,
  listThreads,
  patchThread,
} from "./threads-api";
import { AgentThreadHistoryProvider } from "./thread-history-adapter";

/**
 * Adapter de liste de fils (assistant-ui) adossé au backend local
 * (`/v1/agent/threads`). Une instance par scope :
 *   - `caseId` présent  → historique du dossier.
 *   - `caseId` absent   → historique cabinet (case_id NULL côté serveur).
 *
 * Le backend trie déjà épinglés d'abord puis updated_at DESC : on préserve
 * l'ordre. `pinned` est porté dans `custom.pinned` (le type `RemoteThreadMetadata`
 * expose `custom?: Record<string, unknown>`) pour que la Phase 3 (UI) le lise.
 */

/**
 * Clé localStorage du dernier fil ouvert, scopée par surface (un historique
 * cabinet + un par dossier). On y stocke le `remoteId` (id DB) du fil actif :
 * stable au rechargement, contrairement à l'id LOCAL régénéré à chaque montage.
 * Définie ICI (avec l'adapter) : `delete()` la nettoie, le runtime la lit/écrit.
 */
export function lastThreadKey(caseId?: string): string {
  return `praxia.agent.lastThread.${caseId ?? "cabinet"}`;
}

/** Titre dérivé du 1er message user (Phase 1 : pas d'appel LLM). */
const TITLE_MAX = 50;

function firstUserText(messages: readonly ThreadMessage[]): string {
  const user = messages.find((m) => m.role === "user");
  if (!user) return "";
  return user.content
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ")
    .trim();
}

/** Titre provisoire d'un fil : la question, tronquée. `null` si vide. */
export function truncateTitle(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  return text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX).trimEnd()}…` : text;
}

function deriveTitle(messages: readonly ThreadMessage[]): string | null {
  return truncateTitle(firstUserText(messages));
}

function messageText(m: ThreadMessage): string {
  return m.content
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ")
    .trim();
}

export function caseThreadListAdapter(caseId?: string): RemoteThreadListAdapter {
  return {
    async list() {
      const { data } = await listThreads(caseId);
      return {
        threads: data.map((t) => ({
          status: t.status,
          remoteId: t.id,
          title: t.title,
          custom: { pinned: t.pinned, updatedAt: t.updated_at },
        })),
      };
    },

    async initialize(threadId) {
      const t = await createThread(threadId, caseId);
      return { remoteId: t.id, externalId: undefined };
    },

    async rename(remoteId, title) {
      await patchThread(remoteId, { title });
    },

    async archive(remoteId) {
      await patchThread(remoteId, { status: "archived" });
    },

    async unarchive(remoteId) {
      await patchThread(remoteId, { status: "regular" });
    },

    async delete(remoteId) {
      await deleteThread(remoteId);
      // Fil supprimé = plus de reprise auto : si la clé « dernier fil » de
      // cette surface pointait sur lui, on la nettoie (sinon le prochain
      // montage tenterait de rouvrir un fil disparu).
      try {
        const key = lastThreadKey(caseId);
        if (window.localStorage.getItem(key) === remoteId) {
          window.localStorage.removeItem(key);
        }
      } catch {
        /* localStorage indisponible : le fallback « fil neuf » couvre déjà. */
      }
    },

    async fetch(remoteId) {
      const t = await getThread(remoteId);
      return {
        status: t.status,
        remoteId: t.id,
        title: t.title,
        custom: { pinned: t.pinned, updatedAt: t.updated_at },
      };
    },

    // Titre : on persiste d'abord la troncature (instantané, hors-ligne) puis on
    // demande au serveur un titre LLM. On émet le meilleur titre dans le stream
    // (le runtime lit le texte du stream pour mettre à jour le titre en mémoire).
    async generateTitle(remoteId, messages) {
      const provisional = deriveTitle(messages);
      // Titre provisoire (troncature) persisté tout de suite : si le LLM est lent
      // ou indisponible, la liste a déjà un titre lisible.
      if (provisional) {
        try { await patchThread(remoteId, { title: provisional }); } catch { /* best-effort */ }
      }
      const turns = messages
        .slice(0, 2)
        .map((m) => ({ role: m.role, text: messageText(m) }))
        .filter(
          (t): t is { role: "user" | "assistant"; text: string } =>
            (t.role === "user" || t.role === "assistant") && t.text.length > 0,
        );
      let title = provisional ?? "";
      try {
        if (turns.length > 0) {
          const r = await generateThreadTitle(remoteId, turns);
          if (r.title) title = r.title;
        }
      } catch {
        // garde le titre tronqué — liste utilisable hors-ligne / modèle KO
      }
      return createAssistantStream((controller) => {
        if (title) controller.appendText(title);
      });
    },

    // Monte l'adapter d'historique du fil actif (messages) via RuntimeAdapterProvider.
    unstable_Provider: AgentThreadHistoryProvider,
  };
}
