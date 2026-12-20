import { useEffect } from "react";
import { listAgenda } from "@/lib/api/caseDeadlines";
import { addDays, todayLocal } from "@/lib/dates/local-day";
import { planReminders } from "@/lib/reminders/plan-reminders";

interface NativeBridge {
  notifyNative?: (p: { title: string; body: string }) => Promise<{ ok: boolean }>;
}

const STORAGE_KEY = "praxia:reminders:sent";
const CHECK_MS = 60 * 60 * 1000;
const PURGE_DAYS = 30;

// Filet si localStorage est indisponible : on n'envoie pas en boucle pendant la session.
const memorySent = new Set<string>();

/** Pour les tests uniquement : vide le filet mémoire. */
export function resetRemindersMemoryForTests(): void {
  memorySent.clear();
}

/** Lit le stockage ; tout ce qui n'est pas un objet (null, tableau, nombre, JSON invalide) devient `{}`. */
function readStored(): Record<string, string> {
  const raw = localStorage.getItem(STORAGE_KEY);
  const parsed: unknown = raw ? JSON.parse(raw) : {};
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
}

/** Clés déjà envoyées (valeur stockée = jour d'envoi) ; purge les entrées de plus de 30 jours. */
function readSent(now: Date): Set<string> {
  const sent = new Set(memorySent);
  try {
    const stored = readStored();
    const limit = addDays(todayLocal(now), -PURGE_DAYS);
    const kept: Record<string, string> = {};
    for (const [key, day] of Object.entries(stored)) {
      if (typeof day === "string" && day >= limit) {
        kept[key] = day;
        sent.add(key);
      }
    }
    if (Object.keys(kept).length !== Object.keys(stored).length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
    }
  } catch {
    /* localStorage indisponible : Set mémoire seul */
  }
  return sent;
}

function markSent(key: string, now: Date): void {
  memorySent.add(key);
  try {
    let stored: Record<string, string>;
    try {
      stored = readStored();
    } catch {
      stored = {}; // JSON invalide : on repart d'un objet vide
    }
    stored[key] = todayLocal(now);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    /* idem */
  }
}

/**
 * Rappels natifs d'échéance (J-7, J-1, jour J, puis « En retard » une fois) : au montage puis toutes les 60 min.
 * Ne fait rien (pas même l'appel réseau) hors de l'app, où `notifyNative` est absent.
 */
export function useDeadlineReminders(): void {
  useEffect(() => {
    const bridge = (globalThis as unknown as { praxia?: NativeBridge }).praxia;
    if (!bridge?.notifyNative) return;
    let cancelled = false;

    const check = async (): Promise<void> => {
      try {
        const now = new Date();
        const today = todayLocal(now);
        // Depuis 30 jours (même fenêtre que la purge des clés envoyées) : les échéances en retard en font partie.
        const { data } = await listAgenda(addDays(today, -PURGE_DAYS), addDays(today, 7));
        if (cancelled) return;
        for (const r of planReminders(data, now, readSent(now))) {
          for (const key of r.keys) markSent(key, now);
          void bridge.notifyNative?.({ title: r.title, body: r.body })?.catch(() => {});
        }
      } catch {
        /* silencieux : retenté au prochain passage */
      }
    };

    void check();
    const t = setInterval(() => void check(), CHECK_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);
}
