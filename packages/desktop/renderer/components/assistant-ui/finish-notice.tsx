import * as React from "react";
import { useAuiState } from "@assistant-ui/react";
import { readContextNotice } from "@/lib/agent/context-usage";

/**
 * Motif de fin d'une réponse de l'assistant, et annonce du fil aux lecteurs d'écran.
 *
 * Le serveur range dans `metadata.custom.finishReason` un texte coupé (`length`) ou interrompu par le filtre du
 * fournisseur (`content-filter`) ; assistant-ui marque « Arrêter » par un statut `incomplete` / `cancelled`.
 * Une fin normale ne se signale pas ; une erreur a son propre bandeau.
 */
const LENGTH = "Réponse coupée : la limite de longueur du modèle est atteinte. Demandez la suite si besoin.";
const FILTER = "Réponse interrompue par le filtre du modèle en ligne.";
const CANCELLED = "Réponse arrêtée avant la fin.";

function serverReason(metadata: unknown): unknown {
  if (typeof metadata !== "object" || metadata === null) return undefined;
  const custom = (metadata as { custom?: unknown }).custom;
  if (typeof custom !== "object" || custom === null) return undefined;
  return (custom as { finishReason?: unknown }).finishReason;
}

export function readFinishNotice(metadata: unknown, status: unknown): string | null {
  const reason = serverReason(metadata);
  if (reason === "length") return LENGTH;
  if (reason === "content-filter") return FILTER;
  if (typeof status === "object" && status !== null && (status as { type?: unknown }).type === "incomplete") {
    const r = (status as { reason?: unknown }).reason;
    if (r === "cancelled") return CANCELLED;
    if (r === "length") return LENGTH;
    if (r === "content-filter") return FILTER;
  }
  return null;
}

/** Ligne neutre sous la réponse quand elle ne s'est pas terminée normalement. */
export function FinishNotice({ metadata, status }: { metadata: unknown; status: unknown }) {
  const text = readFinishNotice(metadata, status);
  if (!text) return null;
  return <p className="mt-1 text-xs text-muted-foreground">{text}</p>;
}

/** Ligne sous la réponse quand des messages anciens n'ont été ni envoyés au modèle ni résumés. */
export function ContextNotice({ metadata }: { metadata: unknown }) {
  const text = readContextNotice(metadata);
  if (!text) return null;
  return <p className="mt-1 text-xs text-muted-foreground">{text}</p>;
}

type ThreadMessage = { role: string; status?: unknown; metadata?: unknown };

function lastAssistant(messages: readonly ThreadMessage[]): ThreadMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) if (messages[i]?.role === "assistant") return messages[i];
  return undefined;
}

function endAnnouncement(message: ThreadMessage | undefined): string {
  const notice = readFinishNotice(message?.metadata, message?.status);
  const context = readContextNotice(message?.metadata);
  if (notice) return context ? `${notice} ${context}` : notice;
  const status = message?.status as { type?: unknown; reason?: unknown } | undefined;
  if (status?.type === "incomplete") return "La réponse n'a pas abouti.";
  return context ? `Réponse terminée. ${context}` : "Réponse terminée.";
}

/**
 * Région `aria-live` du fil : annonce le début de la rédaction puis la fin (avec son motif). Le texte de la
 * réponse n'y passe pas (il serait relu fragment par fragment) ; rien n'est annoncé au chargement d'un historique.
 */
export function ThreadLiveStatus() {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const ending = useAuiState((s) => endAnnouncement(lastAssistant(s.thread.messages as readonly ThreadMessage[])));
  // Fil affiché : une fin n'est annoncée que pour le fil où la rédaction a commencé.
  const threadId = useAuiState((s) => (s as { threadListItem?: { id?: string } }).threadListItem?.id ?? null);
  const wasRunning = React.useRef(false);
  const runningThread = React.useRef<string | null>(null);
  const [text, setText] = React.useState("");
  React.useEffect(() => {
    if (wasRunning.current && runningThread.current !== threadId) {
      wasRunning.current = false;
      setText("");
    }
    if (isRunning) {
      runningThread.current = threadId;
      wasRunning.current = true;
      setText("Praxia rédige une réponse.");
    } else if (wasRunning.current) {
      wasRunning.current = false;
      setText(ending);
    }
  }, [isRunning, ending, threadId]);
  return (
    // Pas de role="status" : le bandeau « pas prêt » du fil garde le seul ; la région reste polie et atomique.
    <div aria-live="polite" aria-atomic="true" data-testid="thread-live-status" className="sr-only">
      {text}
    </div>
  );
}
