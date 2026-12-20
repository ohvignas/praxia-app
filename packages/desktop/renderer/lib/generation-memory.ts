import type { PraxiaSource } from "@/lib/api/chat";
import {
  listCaseGenerations,
  putCaseGeneration,
  type CaseGenerationKind,
  type CaseGenerationSource,
} from "@/lib/api/caseGenerations";

/**
 * Générations terminées (analyses, brouillon de conclusions). Conservées dans
 * la base chiffrée du serveur (SQLCipher) via l'API de l'affaire, avec un cache
 * en mémoire le temps que l'app tourne. Jamais dans localStorage ni
 * sessionStorage : Chromium écrit ces stockages sur disque, en clair.
 */
export interface StoredGeneration {
  content: string;
  sources: PraxiaSource[];
  generatedAt: number;
}

const memory = new Map<string, StoredGeneration>();

export function readGeneration(key: string): StoredGeneration | null {
  return memory.get(key) ?? null;
}

export function writeGeneration(key: string, entry: StoredGeneration): void {
  memory.set(key, entry);
}

/** Tests uniquement (simule aussi un redémarrage : rien n'est encore chargé). */
export function clearGenerationMemory(): void {
  memory.clear();
  loads.clear();
}

/** Clé du cache mémoire d'une génération d'affaire. */
export function generationKey(caseId: string, kind: CaseGenerationKind): string {
  return kind === "conclusions" ? `conclusions:${caseId}` : `analysis:${caseId}:${kind}`;
}

/** Extrait maximal envoyé au serveur : une référence, jamais la pièce. */
const EXCERPT_MAX = 300;

function toServerSource(s: PraxiaSource): CaseGenerationSource {
  return {
    n: s.n,
    type: s.type,
    label: s.label,
    snippet: s.snippet.slice(0, EXCERPT_MAX),
    ...(s.documentId !== undefined ? { documentId: s.documentId } : {}),
    ...(s.page !== undefined ? { page: s.page } : {}),
    ...(s.url !== undefined ? { url: s.url } : {}),
  };
}

function fromServerSource(s: CaseGenerationSource): PraxiaSource {
  return { ...s, score: 0 };
}

const loads = new Map<string, Promise<void>>();

/**
 * Charge une fois (par affaire) les générations enregistrées dans le cache
 * mémoire. Une génération déjà en mémoire n'est pas écrasée. Échec réseau :
 * rien n'est chargé, la prochaine demande réessaie.
 */
export function loadCaseGenerations(caseId: string): Promise<void> {
  const pending = loads.get(caseId);
  if (pending) return pending;
  const p = listCaseGenerations(caseId).then(
    ({ data }) => {
      for (const g of data) {
        const key = generationKey(caseId, g.kind);
        if (memory.has(key)) continue;
        const at = Date.parse(g.generated_at);
        memory.set(key, {
          content: g.content,
          sources: g.sources.map(fromServerSource),
          generatedAt: Number.isNaN(at) ? Date.now() : at,
        });
      }
    },
    () => {
      loads.delete(caseId);
    },
  );
  loads.set(caseId, p);
  return p;
}

/**
 * Garde en mémoire et enregistre dans la base chiffrée. Renvoie false si le
 * serveur n'a pas enregistré (le texte reste en mémoire ; l'interface le signale).
 */
export function saveGeneration(caseId: string, kind: CaseGenerationKind, entry: StoredGeneration): Promise<boolean> {
  memory.set(generationKey(caseId, kind), entry);
  return putCaseGeneration(caseId, kind, {
    content: entry.content,
    sources: entry.sources.map(toServerSource),
    generated_at: new Date(entry.generatedAt).toISOString(),
  }).then(
    () => true,
    () => false,
  );
}

const LEGACY_PREFIXES = ["praxia:analysis:", "praxia:conclusions:"];

/** Supprime les anciennes copies en clair laissées par les versions précédentes. */
export function purgeLegacyGenerationStorage(): void {
  for (const getStorage of [() => localStorage, () => sessionStorage]) {
    try {
      const storage = getStorage();
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && LEGACY_PREFIXES.some((p) => key.startsWith(p))) keys.push(key);
      }
      for (const key of keys) storage.removeItem(key);
    } catch {
      // stockage indisponible : rien à purger
    }
  }
}
