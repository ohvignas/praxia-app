/**
 * useCaseAnalysis — LLM-powered analysis cards for a case.
 *
 * Honesty rules:
 *  - Never auto-generates on page load (user must click "Générer").
 *  - Saves the finished result in the encrypted database (server API), with a
 *    memory cache keyed by (caseId, kind) — never in localStorage.
 *  - Shows errors honestly if Ollama is unavailable.
 *  - Never fabricates text — only displays what the LLM actually returned.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { streamChat, type PraxiaSource, type StreamChatHandle } from "@/lib/api/chat";
import { useElapsedSeconds } from "@/hooks/useElapsedSeconds";
import { generationKey, loadCaseGenerations, readGeneration } from "@/lib/generation-memory";
import { useGenerationSave } from "@/hooks/useGenerationSave";
import { describeParties, roleLabel, type ConclusionsPromptInput } from "@/hooks/useConclusionsDraft";
import { useReportGeneration } from "@/lib/generation-activity";

export type AnalysisKind = "synthesis" | "strengths" | "financial";

export type AnalysisStatus = "idle" | "loading" | "done" | "error";

export interface UseCaseAnalysisResult {
  content: string;
  status: AnalysisStatus;
  generatedAt: number | null;
  error: Error | null;
  /** Pièces lues par le serveur (citations [n] → pièce). */
  sources: PraxiaSource[];
  /** Secondes écoulées depuis le clic, tant que le 1er texte n'est pas arrivé. */
  elapsedSeconds: number;
  generate: () => void;
  /** Arrête la génération en cours : rien n'est enregistré, la dernière analyse terminée revient. */
  abort: () => void;
  /** Le modèle s'est arrêté faute de place : texte incomplet, affiché mais pas enregistré. */
  truncated: boolean;
  /** L'enregistrement dans la base chiffrée a échoué : le texte n'est qu'en mémoire. */
  saveFailed: boolean;
  /** Renvoie le dernier résultat au serveur. */
  retrySave: () => void;
}

const PROMPTS: Record<AnalysisKind, string> = {
  synthesis:
    "Rédige une synthèse du dossier à partir des pièces : faits reprochés avec leurs dates, qualification retenue, procédure en cours (juridiction, date d'audience), demandes. Cite chaque fait avec [n]. 2-3 paragraphes.",
  strengths:
    "Analyse, du point de vue de la partie représentée (le client du cabinet), les forces de sa position et les points d'attention (ses faiblesses) à partir des pièces. Ne dis jamais qu'un élément est absent s'il figure dans une pièce. Réponds en deux listes Markdown : '## Forces' et '## Points d'attention'.",
  financial:
    "Quels sont les enjeux financiers du dossier (montants en jeu, demandes chiffrées) d'après les pièces ? Liste-les avec les montants.",
};

/**
 * Contexte de représentation ajouté en tête des consignes (le modèle inversait
 * qui a saisi la juridiction). Chaîne → dépendance stable pour `generate`.
 */
export function analysisContext(rep: ConclusionsPromptInput | null): string | null {
  if (!rep) return null;
  const opposing = rep.opposingParty ?? "la partie adverse";
  const parties = describeParties(rep);
  return [
    `Le client du cabinet est ${rep.clientName} (${roleLabel(rep.clientRole)}) ; la partie adverse est ${opposing}.`,
    ...(parties ? [parties] : []),
  ].join(" ");
}

export function useCaseAnalysis(
  caseId: string | undefined,
  kind: AnalysisKind,
  /** Partie représentée et partie adverse (cf. `analysisContext`), si connues. */
  context: string | null = null,
): UseCaseAnalysisResult {
  const [content, setContent] = useState("");
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [sources, setSources] = useState<PraxiaSource[]>([]);
  const [truncated, setTruncated] = useState(false);
  // Le compteur ne tourne que tant que rien ne s'est encore affiché.
  const elapsedSeconds = useElapsedSeconds(status === "loading" && content === "");
  const { saveFailed, save, retrySave } = useGenerationSave(caseId, kind);
  useReportGeneration(status === "loading");

  // Une génération lancée entre-temps n'est pas écrasée par le chargement.
  const startedRef = useRef(false);
  const handleRef = useRef<StreamChatHandle | null>(null);
  // Numéro de la génération en cours : les rappels d'une génération arrêtée ou remplacée sont ignorés.
  const runRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runRef.current += 1;
      handleRef.current?.abort();
      handleRef.current = null;
    };
  }, []);

  // Au montage : cache mémoire, sinon la base chiffrée (API de l'affaire).
  useEffect(() => {
    if (!caseId) return;
    let cancelled = false;
    const restore = (): boolean => {
      const cached = readGeneration(generationKey(caseId, kind));
      if (!cached) return false;
      setContent(cached.content);
      setSources(cached.sources);
      setGeneratedAt(cached.generatedAt);
      setStatus("done");
      return true;
    };
    if (!restore()) {
      void loadCaseGenerations(caseId).then(() => {
        if (!cancelled && !startedRef.current) restore();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [caseId, kind]);

  const abort = useCallback(() => {
    runRef.current += 1;
    handleRef.current?.abort();
    handleRef.current = null;
    if (!mountedRef.current) return;
    setTruncated(false);
    // Le texte partiel n'est jamais gardé : retour à la dernière analyse terminée, sinon à l'état initial.
    const previous = caseId ? readGeneration(generationKey(caseId, kind)) : null;
    setContent(previous?.content ?? "");
    setSources(previous?.sources ?? []);
    setGeneratedAt(previous?.generatedAt ?? null);
    setStatus(previous ? "done" : "idle");
  }, [caseId, kind]);

  const generate = useCallback(() => {
    if (!caseId) return;
    handleRef.current?.abort();
    startedRef.current = true;
    const run = ++runRef.current;
    setStatus("loading");
    setError(null);
    setTruncated(false);
    setContent("");
    setSources([]);
    let accumulated = "";
    let received: PraxiaSource[] = [];

    handleRef.current = streamChat(
      {
        model: "praxia-local",
        messages: [{ role: "user", content: context ? `${context}\n\n${PROMPTS[kind]}` : PROMPTS[kind] }],
        praxia_case_id: caseId,
        praxia_whole_case: true,
      },
      {
        onSources(list) {
          if (run !== runRef.current) return;
          received = list;
          setSources(list);
        },
        onDelta(delta) {
          if (run !== runRef.current) return;
          accumulated += delta;
          setContent(accumulated);
        },
        onComplete(end) {
          if (run !== runRef.current) return;
          handleRef.current = null;
          const cut = end?.truncated === true;
          // Un texte coupé en pleine phrase reste affiché mais n'est pas enregistré comme une analyse terminée.
          if (accumulated.trim() && !cut) {
            const at = Date.now();
            save({ content: accumulated, sources: received, generatedAt: at });
            setGeneratedAt(at);
          } else if (cut) {
            // Le texte affiché n'est pas celui de l'analyse enregistrée : sa date ne le décrit pas.
            setGeneratedAt(null);
          }
          setTruncated(cut);
          setStatus("done");
        },
        onError(err) {
          if (run !== runRef.current) return;
          handleRef.current = null;
          setError(err);
          setStatus("error");
        },
      },
    );
  }, [caseId, kind, context, save]);

  return {
    content,
    status,
    generatedAt,
    error,
    sources,
    elapsedSeconds,
    generate,
    abort,
    truncated,
    saveFailed,
    retrySave,
  };
}
