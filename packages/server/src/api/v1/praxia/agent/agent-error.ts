// Classement des erreurs de l'agent : le renderer reçoit un code stable + un message
// français (jamais le message brut du fournisseur, en anglais et avec noms techniques).
import { ONLINE_LLM_HOSTS } from "../../../../llm/online-pseudonymizer.js";

export type AgentErrorCode =
  | "model_missing"
  | "ai_unreachable"
  | "conversation_invalid"
  | "timeout"
  | "no_answer"
  | "online_key_invalid"
  | "online_credit"
  | "online_rate_limited"
  | "online_unreachable"
  | "online_pii_refused"
  | "online_pii_detector_missing"
  | "online_pii_detector_downloading"
  | "online_pii_tool_description"
  | "online_pii_timeout"
  | "online_host_not_allowed"
  | "unknown";

export const AGENT_ERROR_MESSAGES: Record<AgentErrorCode, string> = {
  model_missing: "L'assistant ne peut pas répondre : le modèle d'IA choisi n'est pas installé sur ce Mac.",
  ai_unreachable: "L'assistant ne peut pas répondre : le moteur d'IA de ce Mac ne s'est pas lancé.",
  conversation_invalid: "Cette conversation n'a pas pu être relue par l'assistant.",
  timeout: "L'assistant a mis trop de temps à répondre.",
  no_answer: "L'assistant n'a pas formulé de réponse.",
  online_key_invalid: "Le modèle en ligne a refusé votre clé. Vérifiez votre clé dans Réglages › Modèle IA.",
  online_credit:
    "Le crédit de votre compte chez le fournisseur du modèle en ligne est épuisé. Rechargez-le chez ce fournisseur ou repassez au modèle local dans Réglages › Modèle IA.",
  online_rate_limited: "Le modèle en ligne est saturé pour le moment. Réessayez dans quelques instants.",
  online_unreachable:
    "Le modèle en ligne est injoignable. Vérifiez la connexion internet et votre clé dans Réglages › Modèle IA, ou repassez au modèle local.",
  online_pii_refused:
    "Rien n'a été envoyé au modèle en ligne : les données client n'ont pas pu être pseudonymisées sur ce Mac (détecteur de données personnelles indisponible). Réessayez, ou repassez au modèle local dans Réglages › Modèle IA.",
  online_pii_detector_missing:
    "Rien n'a été envoyé au modèle en ligne : le détecteur de données personnelles n'est pas installé sur ce Mac et son téléchargement n'a pas abouti. Vérifiez la connexion internet puis réessayez (le téléchargement reprend où il s'était arrêté), ou repassez au modèle local dans Réglages › Modèle IA.",
  online_pii_detector_downloading:
    "Rien n'a été envoyé au modèle en ligne : le détecteur de données personnelles se télécharge sur ce Mac (1,2 Go, une seule fois). Réessayez dans quelques minutes.",
  online_pii_tool_description:
    "Rien n'a été envoyé au modèle en ligne : la description d'un outil (souvent un serveur MCP tiers) contient une donnée personnelle. Désactivez cet outil ou ce serveur MCP, ou repassez au modèle local dans Réglages › Modèle IA.",
  online_pii_timeout:
    "Rien n'a été envoyé au modèle en ligne : la pseudonymisation des données client a pris trop de temps sur ce Mac. Réessayez avec moins de pièces ou un document plus court (au besoin dans une nouvelle conversation), ou repassez au modèle local dans Réglages › Modèle IA.",
  online_host_not_allowed: "Adresse du fournisseur non autorisée par Praxia : rien n'a été envoyé.",
  unknown: "L'assistant n'a pas pu répondre.",
};

/** Refus de pseudonymisation (T12), cherché dans toute la chaîne des causes. */
function piiRefusalCode(error: unknown): AgentErrorCode | null {
  let cur: unknown = error;
  for (let i = 0; i < 8 && cur && typeof cur === "object"; i += 1) {
    const e = cur as { name?: unknown; reason?: unknown; cause?: unknown };
    if (e.name === "OnlinePseudonymizationError") {
      if (e.reason === "detector_missing") return "online_pii_detector_missing";
      if (e.reason === "detector_downloading") return "online_pii_detector_downloading";
      if (e.reason === "tool_description_pii") return "online_pii_tool_description";
      if (e.reason === "pii_timeout") return "online_pii_timeout";
      if (e.reason === "host_not_allowed") return "online_host_not_allowed";
      return "online_pii_refused";
    }
    cur = e.cause;
  }
  return null;
}

/** Masque toute clé de la forme `sk-…` (OpenAI, OpenRouter `sk-or-…`, fragment étoilé) d'un texte destiné aux journaux. */
export function redactKeys(text: string): string {
  return text.replace(/sk-[A-Za-z0-9_*-]{8,}/g, "sk-…");
}

/** Tous les hôtes de la liste fixe, quel que soit le fournisseur (Mistral, OpenRouter, Scaleway, OVHcloud, OpenAI). */
const ONLINE_HOSTS: ReadonlySet<string> = new Set(Object.values(ONLINE_LLM_HOSTS).flat());

/** URL https d'un hôte de la liste fixe (correspondance exacte de l'hôte). */
function isOnlineProviderUrl(url: unknown): boolean {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && ONLINE_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/** Erreur HTTP du moteur en ligne dans la chaîne des causes : statut seul (jamais l'URL, le message ni la clé). */
function onlineHttpError(error: unknown): { name: string; status: number | null } | null {
  let cur: unknown = error;
  for (let i = 0; i < 4 && cur && typeof cur === "object"; i += 1) {
    const e = cur as { statusCode?: unknown; url?: unknown; message?: unknown; name?: unknown; cause?: unknown };
    const online =
      isOnlineProviderUrl(e.url) ||
      (typeof e.message === "string" && e.message.startsWith("Modèle en ligne")) ||
      e.name === "OnlineModelHttpError";
    if (online) {
      return { name: typeof e.name === "string" ? e.name : "Error", status: typeof e.statusCode === "number" ? e.statusCode : null };
    }
    cur = e.cause;
  }
  return null;
}

/** Erreur venant du moteur en ligne : statut HTTP et hôte du fournisseur (jamais la clé). */
function onlineErrorCode(error: unknown): AgentErrorCode | null {
  const online = onlineHttpError(error);
  if (!online) return null;
  const { status } = online;
  if (status === 401 || status === 403) return "online_key_invalid";
  if (status === 402) return "online_credit";
  if (status === 429) return "online_rate_limited";
  if (status === null) return "online_unreachable";
  return null;
}

function errorText(error: unknown): string {
  const parts: string[] = [];
  let cur: unknown = error;
  for (let i = 0; i < 4 && cur; i += 1) {
    if (cur instanceof Error) {
      parts.push(cur.name, cur.message);
      const body = (cur as { responseBody?: unknown }).responseBody;
      if (typeof body === "string") parts.push(body);
      cur = (cur as { cause?: unknown }).cause;
    } else {
      parts.push(typeof cur === "string" ? cur : "");
      break;
    }
  }
  return parts.join(" ");
}

/** `online` : le tour est parti vers le modèle en ligne (moteur réellement utilisé, côté serveur). */
export interface AgentErrorContext {
  online?: boolean;
}

export function classifyAgentError(error: unknown, context: AgentErrorContext = {}): AgentErrorCode {
  const piiCode = piiRefusalCode(error);
  if (piiCode) return piiCode;
  const onlineCode = onlineErrorCode(error);
  if (onlineCode) return onlineCode;
  const text = errorText(error);
  if (/AbortError|TimeoutError|timed? ?out/i.test(text)) return "timeout";
  if (/model\b.*not found|try pulling/i.test(text)) return "model_missing";
  // Coupure réseau : en ligne, c'est OpenRouter qui est injoignable, pas le moteur de ce Mac (I-1).
  if (/ECONNREFUSED|ECONNRESET|fetch failed|Cannot connect to API/i.test(text)) {
    return context.online ? "online_unreachable" : "ai_unreachable";
  }
  if (/InvalidPromptError|ModelMessage\[\]|Invalid prompt/i.test(text)) return "conversation_invalid";
  return "unknown";
}

// L'utilisateur ne voit que le message français : l'erreur d'origine est journalisée
// côté serveur (nom + message seulement, jamais le prompt) pour diagnostiquer les « unknown ».
// Erreur HTTP du fournisseur en ligne : statut seul, jamais son message (il peut recopier un fragment de clé).
function logAgentError(code: AgentErrorCode, error: unknown): void {
  const online = onlineHttpError(error);
  if (online && online.status !== null) {
    console.error(`[agent] erreur assistant (${code}) :`, `${online.name}: HTTP ${online.status}`);
    return;
  }
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === "string" ? error : "non-Error";
  console.error(`[agent] erreur assistant (${code}) :`, redactKeys(detail));
}

/** Message français seul (pour les réponses non-streaming). */
export function agentErrorMessage(error: unknown, context: AgentErrorContext = {}): string {
  const code = classifyAgentError(error, context);
  logAgentError(code, error);
  return messageFor(code, error);
}

/** Avancement du téléchargement du détecteur porté par l'erreur (chaîne des causes). */
function downloadPercent(error: unknown): number | null {
  let cur: unknown = error;
  for (let i = 0; i < 8 && cur && typeof cur === "object"; i += 1) {
    const e = cur as { name?: unknown; percent?: unknown; cause?: unknown };
    if (e.name === "OnlinePseudonymizationError" && typeof e.percent === "number") return Math.round(e.percent);
    cur = e.cause;
  }
  return null;
}

/** Nom de l'outil fautif porté par l'erreur (refus `tool_description_pii`). */
function faultyTool(error: unknown): string | null {
  let cur: unknown = error;
  for (let i = 0; i < 8 && cur && typeof cur === "object"; i += 1) {
    const e = cur as { name?: unknown; tool?: unknown; cause?: unknown };
    if (e.name === "OnlinePseudonymizationError" && typeof e.tool === "string") return e.tool.slice(0, 80);
    cur = e.cause;
  }
  return null;
}

function messageFor(code: AgentErrorCode, error: unknown): string {
  if (code === "online_pii_tool_description") {
    const tool = faultyTool(error);
    return tool
      ? AGENT_ERROR_MESSAGES[code].replace("la description d'un outil", `la description de l'outil « ${tool} »`)
      : AGENT_ERROR_MESSAGES[code];
  }
  const percent = code === "online_pii_detector_downloading" ? downloadPercent(error) : null;
  return percent === null
    ? AGENT_ERROR_MESSAGES[code]
    : AGENT_ERROR_MESSAGES[code].replace("(1,2 Go, une seule fois)", `(1,2 Go, une seule fois ; ${percent} % reçus)`);
}

export function agentErrorText(error: unknown, context: AgentErrorContext = {}): string {
  const code = classifyAgentError(error, context);
  logAgentError(code, error);
  return JSON.stringify({ code, message: messageFor(code, error) });
}
