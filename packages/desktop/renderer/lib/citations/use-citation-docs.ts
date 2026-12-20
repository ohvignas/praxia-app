import { useEffect, useState } from "react";
import { listCaseDocuments } from "@/lib/api/cases";

export interface CitationDocs {
  status: "loading" | "ready" | "error";
  docs: Array<{ id: string; originalName: string }>;
}

const TTL_MS = 15_000;
interface Entry {
  at: number;
  value: CitationDocs;
  promise: Promise<void> | null;
  listeners: Set<(v: CitationDocs) => void>;
}
const cache = new Map<string, Entry>();

export function resetCitationDocsCache(): void {
  cache.clear();
}

function load(caseId: string): Entry {
  let entry = cache.get(caseId);
  if (entry && (entry.promise || Date.now() - entry.at < TTL_MS)) return entry;
  const e: Entry = entry ?? { at: 0, value: { status: "loading", docs: [] }, promise: null, listeners: new Set() };
  entry = e;
  cache.set(caseId, e);
  e.promise = listCaseDocuments(caseId)
    .then((res) => {
      e.value = { status: "ready", docs: res.data.map((d) => ({ id: d.id, originalName: d.name })) };
    })
    .catch(() => {
      // On garde la liste déjà connue ; sinon état d'erreur neutre.
      if (e.value.status !== "ready") e.value = { status: "error", docs: [] };
    })
    .finally(() => {
      e.at = Date.now();
      e.promise = null;
      e.listeners.forEach((l) => l(e.value));
    });
  return e;
}

/** Liste des pièces d'une affaire, partagée entre toutes les pastilles (une requête par affaire). */
export function useCitationDocs(caseId: string | undefined): CitationDocs {
  const [value, setValue] = useState<CitationDocs>(() =>
    caseId ? (cache.get(caseId)?.value ?? { status: "loading", docs: [] }) : { status: "ready", docs: [] },
  );
  useEffect(() => {
    if (!caseId) return;
    const entry = load(caseId);
    setValue(entry.value);
    entry.listeners.add(setValue);
    return () => {
      entry.listeners.delete(setValue);
    };
  }, [caseId]);
  return value;
}
