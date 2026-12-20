import { useCallback, useEffect, useRef, useState } from "react";
import { streamChat, type ChatMessage, type PraxiaSource, type StreamChatHandle } from "@/lib/api/chat";
import {
  generationKey,
  loadCaseGenerations,
  readGeneration,
  type StoredGeneration,
} from "@/lib/generation-memory";
import { useGenerationSave } from "@/hooks/useGenerationSave";
import { useReportGeneration } from "@/lib/generation-activity";

export type ConclusionsClientRole = "demandeur" | "defendeur" | "autre";

const ROLE_LABELS: Record<ConclusionsClientRole, string> = {
  demandeur: "partie demanderesse",
  defendeur: "partie défenderesse",
  autre: "partie représentée",
};

export function roleLabel(role: ConclusionsClientRole): string {
  return ROLE_LABELS[role];
}

export interface ConclusionsPromptInput {
  clientName: string;
  clientRole: ConclusionsClientRole;
  opposingParty: string | null;
  court: string | null;
}

/**
 * System prompt instructing the model to draft structured French legal
 * "conclusions" for the party the lawyer represents, grounded ONLY in the case
 * documents surfaced by the server's RAG context (injected as system context
 * when `praxia_case_id` is set).
 *
 * Hard constraints: no invented facts, cite sources as [n], plan structuré,
 * never a request for the opposing party.
 */
/**
 * Qui a saisi la juridiction, écrit en toutes lettres (le modèle inversait les
 * parties dans la synthèse). Rôle « autre » : rien à affirmer.
 */
export function describeParties(input: ConclusionsPromptInput): string | null {
  if (input.clientRole === "autre") return null;
  const opposing = input.opposingParty ?? "la partie adverse";
  const [demandeur, defendeur] =
    input.clientRole === "demandeur" ? [input.clientName, opposing] : [opposing, input.clientName];
  return `Partie demanderesse (elle a saisi la juridiction) : ${demandeur}. Partie défenderesse : ${defendeur}.`;
}

export function buildConclusionsPrompt(input: ConclusionsPromptInput): string {
  const roleLabel = ROLE_LABELS[input.clientRole];
  const opposing = input.opposingParty ?? "la partie adverse";
  const parties = describeParties(input);
  return [
    "Tu es l'assistant de rédaction juridique de Praxia, au service d'un avocat français.",
    `Ta tâche : rédiger un BROUILLON de conclusions pour le dossier en cours, pour ${input.clientName}, ${roleLabel}` +
      (input.opposingParty ? `, contre ${input.opposingParty}.` : "."),
    `Tu défends exclusivement les intérêts de ${input.clientName}. Ne formule jamais de demande au profit de ${opposing}.`,
    `Vous rédigez pour ${input.clientName} (${roleLabel}) contre ${opposing}. ` +
      `Chaque moyen de la DISCUSSION et chaque demande du dispositif doit servir ${input.clientName}. ` +
      `Ne jamais demander au juge de retenir la thèse de ${opposing}.`,
    ...(parties ? [parties] : []),
    "",
    "Règles impératives :",
    "- Fonde-toi UNIQUEMENT sur les pièces et documents du dossier fournis en contexte.",
    "- N'invente aucun fait, aucune date, aucun montant, aucune jurisprudence.",
    "- Lorsqu'un élément provient d'une pièce, cite-la au format [n] (n = numéro de la source fournie en contexte).",
    "- Si une information manque pour étayer un point, indique-le par « [à compléter] » plutôt que de l'inventer.",
    `- Rédige en français juridique sobre, en défense des intérêts de ${input.clientName} (« Pour ${input.clientName}, ${roleLabel} »).`,
    "",
    "Structure attendue (titres en majuscules) :",
    "I. RAPPEL DES FAITS ET DE LA PROCÉDURE",
    "II. DISCUSSION (moyens de droit, articulés et rattachés aux pièces)",
    `III. PAR CES MOTIFS (demandes adressées à la juridiction : ${input.court ?? "juridiction saisie"})`,
  ].join("\n");
}

const CONCLUSIONS_USER_PROMPT =
  "Rédige le brouillon de conclusions pour ce dossier en respectant strictement la structure " +
  "et les règles ci-dessus, en t'appuyant exclusivement sur les pièces du dossier.";

export type CachedConclusionsDraft = StoredGeneration;

/**
 * Brouillon terminé enregistré dans la base chiffrée (API de l'affaire) et
 * gardé en mémoire (jamais dans sessionStorage : Chromium l'écrit sur disque,
 * en clair). Un brouillon interrompu n'est pas conservé.
 */
export function readConclusionsDraft(caseId: string): CachedConclusionsDraft | null {
  return readGeneration(generationKey(caseId, "conclusions"));
}

export interface UseConclusionsDraftResult {
  /** The streamed draft text (grows during generation). */
  draft: string;
  /** Pièces lues par le serveur (citations [n] → pièce). */
  sources: PraxiaSource[];
  isStreaming: boolean;
  /** True once at least one generation has been started. */
  hasGenerated: boolean;
  /** Génération lancée, aucun texte encore reçu : l'ancien brouillon (s'il existe) reste affiché. */
  awaitingFirstText: boolean;
  /** Les pièces de la génération en cours ont été lues (la rédaction commence). */
  newSourcesRead: boolean;
  /** Last transport/LLM error, cleared on the next generate. */
  error: Error | null;
  /** Le moteur a coupé le texte avant la fin : affiché, jamais enregistré comme terminé. */
  truncated: boolean;
  /** Start (or restart) drafting. No-op when no case id is available. */
  generate: () => void;
  /** Cancel an in-flight stream. */
  abort: () => void;
  /** L'enregistrement dans la base chiffrée a échoué : le brouillon n'est qu'en mémoire. */
  saveFailed: boolean;
  /** Renvoie le dernier brouillon au serveur. */
  retrySave: () => void;
}

/**
 * Drafts case "conclusions" by reusing the exact same chat backend as the
 * case Assistant (`POST /v1/chat/completions`, SSE streaming). The case id is
 * forwarded as `praxia_case_id` so the server grounds the answer in the case's
 * indexed documents (RAG).
 *
 * When `caseId` is undefined or the represented party is unknown, `generate`
 * is a no-op and callers should disable the trigger.
 */
export function useConclusionsDraft(options: {
  caseId: string | undefined;
  /** Partie représentée, partie adverse et juridiction de l'affaire ; sans rôle connu, rien n'est généré. */
  representation?: ConclusionsPromptInput | null;
  model?: string;
}): UseConclusionsDraftResult {
  const { caseId } = options;
  const representation = options.representation ?? null;
  const model = options.model ?? "praxia-local";
  const [cached] = useState(() => (caseId ? readConclusionsDraft(caseId) : null));
  const [draft, setDraft] = useState(cached?.content ?? "");
  const [sources, setSources] = useState<PraxiaSource[]>(cached?.sources ?? []);
  const [isStreaming, setIsStreaming] = useState(false);
  const [hasGenerated, setHasGenerated] = useState(cached !== null);
  const [error, setError] = useState<Error | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [awaitingFirstText, setAwaitingFirstText] = useState(false);
  const [newSourcesRead, setNewSourcesRead] = useState(false);
  const handleRef = useRef<StreamChatHandle | null>(null);
  // Numéro de la génération en cours : les rappels d'une génération arrêtée ou remplacée sont ignorés.
  const runRef = useRef(0);
  const { saveFailed, save, retrySave } = useGenerationSave(caseId, "conclusions");
  useReportGeneration(isStreaming);
  // Évite les setState après démontage : un stream en cours est avorté au
  // unmount et les callbacks tardifs (delta/erreur d'abort) sont ignorés.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      handleRef.current?.abort();
      handleRef.current = null;
    };
  }, []);

  // Au montage, sans brouillon en mémoire : chargement depuis la base chiffrée.
  // Une génération lancée entre-temps n'est pas écrasée.
  const startedRef = useRef(false);
  useEffect(() => {
    if (!caseId || cached) return;
    let cancelled = false;
    void loadCaseGenerations(caseId).then(() => {
      if (cancelled || startedRef.current || !mountedRef.current) return;
      const stored = readConclusionsDraft(caseId);
      if (!stored) return;
      setDraft(stored.content);
      setSources(stored.sources);
      setHasGenerated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [caseId, cached]);

  const abort = useCallback(() => {
    runRef.current += 1;
    handleRef.current?.abort();
    handleRef.current = null;
    if (!mountedRef.current) return;
    setIsStreaming(false);
    setAwaitingFirstText(false);
    setTruncated(false);
    // Le brouillon partiel n'est jamais gardé : on revient au dernier brouillon terminé, sinon à l'état initial.
    const previous = caseId ? readConclusionsDraft(caseId) : null;
    setDraft(previous?.content ?? "");
    setSources(previous?.sources ?? []);
    setHasGenerated(previous !== null);
  }, [caseId]);

  const generate = useCallback(() => {
    if (!caseId || !representation) return;
    handleRef.current?.abort();
    startedRef.current = true;
    const run = ++runRef.current;

    const messages: ChatMessage[] = [
      { role: "system", content: buildConclusionsPrompt(representation) },
      { role: "user", content: CONCLUSIONS_USER_PROMPT },
    ];

    // L'ancien brouillon et ses sources restent affichés jusqu'au premier texte du nouveau : rien n'est
    // effacé tant qu'il n'y a rien pour le remplacer (une génération ratée le réaffiche de toute façon).
    setError(null);
    setTruncated(false);
    setHasGenerated(true);
    setIsStreaming(true);
    setAwaitingFirstText(true);
    setNewSourcesRead(false);
    let accumulated = "";
    let received: PraxiaSource[] = [];
    let replaced = false;

    handleRef.current = streamChat(
      { model, messages, praxia_case_id: caseId, praxia_whole_case: true },
      {
        onSources(list) {
          if (run !== runRef.current) return;
          received = list;
          if (mountedRef.current) setNewSourcesRead(true);
        },
        onDelta(delta) {
          if (run !== runRef.current) return;
          accumulated += delta;
          if (!mountedRef.current) return;
          if (replaced) {
            setDraft((prev) => prev + delta);
            return;
          }
          // Premier texte visible (pas seulement des blancs) : il remplace l'ancien brouillon.
          if (accumulated.trim() === "") return;
          replaced = true;
          setDraft(accumulated);
          setSources(received);
          setAwaitingFirstText(false);
        },
        onComplete(end) {
          if (run !== runRef.current) return;
          handleRef.current = null;
          const cut = end?.truncated === true;
          // Seul un brouillon terminé remplace celui en cache : un texte coupé en pleine phrase n'est pas enregistré.
          if (accumulated.trim() && !cut) {
            save({ content: accumulated, sources: received, generatedAt: Date.now() });
          }
          if (!mountedRef.current) return;
          setTruncated(cut);
          setIsStreaming(false);
          setAwaitingFirstText(false);
        },
        onError(err) {
          if (run !== runRef.current) return;
          handleRef.current = null;
          if (!mountedRef.current) return;
          // Régénération ratée : on réaffiche le dernier brouillon terminé.
          const previous = readConclusionsDraft(caseId);
          if (previous) {
            setDraft(previous.content);
            setSources(previous.sources);
          }
          setError(err);
          setIsStreaming(false);
          setAwaitingFirstText(false);
        },
      },
    );
  }, [caseId, representation, model, save]);

  return {
    draft,
    sources,
    isStreaming,
    hasGenerated,
    awaitingFirstText,
    newSourcesRead,
    error,
    truncated,
    generate,
    abort,
    saveFailed,
    retrySave,
  };
}
