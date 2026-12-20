import { messageUtilisateur } from "../api/user-message";

// Lecture de l'erreur de l'assistant envoyée par le serveur (JSON { code, message }).
// Les textes de conseil vivent ici : le serveur ne renvoie que le code et le message.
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

const ADVICE: Record<AgentErrorCode, string> = {
  model_missing: "Ouvrez Réglages › Modèle IA pour l'installer ou en choisir un autre.",
  ai_unreachable: "Quittez puis rouvrez Praxia. Si le problème continue, ouvrez Réglages › Modèle IA.",
  conversation_invalid: "Cliquez sur « Réessayer » ou ouvrez une nouvelle conversation.",
  timeout: "Cliquez sur « Réessayer ».",
  no_answer: "Cliquez sur « Réessayer ».",
  online_key_invalid: "Vérifiez votre clé dans Réglages › Modèle IA.",
  online_credit: "Rechargez-le chez ce fournisseur, ou repassez au modèle local dans Réglages › Modèle IA.",
  online_rate_limited: "Cliquez sur « Réessayer » dans quelques instants.",
  online_unreachable: "Vérifiez la connexion internet et votre clé dans Réglages › Modèle IA, ou repassez au modèle local.",
  online_pii_refused: "Cliquez sur « Réessayer », ou repassez au modèle local dans Réglages › Modèle IA.",
  online_pii_detector_missing:
    "Vérifiez la connexion internet puis cliquez sur « Réessayer » : le téléchargement du détecteur reprend. Sinon, repassez au modèle local dans Réglages › Modèle IA.",
  online_pii_detector_downloading:
    "Cliquez sur « Réessayer » dans quelques minutes, ou repassez au modèle local dans Réglages › Modèle IA en attendant.",
  online_pii_tool_description:
    "Désactivez l'outil ou le serveur MCP nommé dans le message, ou repassez au modèle local dans Réglages › Modèle IA.",
  online_pii_timeout:
    "Réessayez avec moins de pièces ou un document plus court, ou repassez au modèle local dans Réglages › Modèle IA.",
  online_host_not_allowed: "Choisissez à nouveau votre fournisseur dans Réglages › Modèle IA, ou repassez au modèle local.",
  unknown: "Cliquez sur « Réessayer ».",
};

const MESSAGES: Record<AgentErrorCode, string> = {
  model_missing: "L'assistant ne peut pas répondre : le modèle d'IA choisi n'est pas installé sur ce Mac.",
  ai_unreachable: "L'assistant ne peut pas répondre : le moteur d'IA de ce Mac ne s'est pas lancé.",
  conversation_invalid: "Cette conversation n'a pas pu être relue par l'assistant.",
  timeout: "L'assistant a mis trop de temps à répondre.",
  no_answer: "L'assistant n'a pas formulé de réponse.",
  online_key_invalid: "Le modèle en ligne a refusé votre clé.",
  online_credit: "Le crédit de votre compte chez le fournisseur du modèle en ligne est épuisé.",
  online_rate_limited: "Le modèle en ligne est saturé pour le moment.",
  online_unreachable: "Le modèle en ligne est injoignable.",
  online_pii_refused: "Rien n'a été envoyé au modèle en ligne : les données client n'ont pas pu être pseudonymisées.",
  online_pii_detector_missing:
    "Rien n'a été envoyé au modèle en ligne : le détecteur de données personnelles n'est pas installé sur ce Mac.",
  online_pii_detector_downloading:
    "Rien n'a été envoyé au modèle en ligne : le détecteur de données personnelles se télécharge sur ce Mac.",
  online_pii_tool_description:
    "Rien n'a été envoyé au modèle en ligne : la description d'un outil contient une donnée personnelle.",
  online_pii_timeout:
    "Rien n'a été envoyé au modèle en ligne : la pseudonymisation a pris trop de temps.",
  online_host_not_allowed: "Adresse du fournisseur non autorisée par Praxia : rien n'a été envoyé.",
  unknown: "L'assistant n'a pas pu répondre.",
};

function isCode(v: unknown): v is AgentErrorCode {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(ADVICE, v);
}

export function parseAgentError(raw: unknown): { code: AgentErrorCode; message: string; advice: string } {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as { code?: unknown; message?: unknown };
      if (parsed && isCode(parsed.code)) {
        const message = typeof parsed.message === "string" && parsed.message ? parsed.message : MESSAGES[parsed.code];
        return { code: parsed.code, message, advice: ADVICE[parsed.code] };
      }
    } catch {
      // chaîne non JSON : erreur inconnue
    }
  }
  return { code: "unknown", message: MESSAGES.unknown, advice: ADVICE.unknown };
}

/**
 * Erreur d'une génération (synthèse, forces, conclusions) : code connu → message et
 * conseil associés ; sinon le message reçu s'il est une phrase française (cf. `streamChat`), jamais un texte
 * technique (« 500 Internal Server Error… », « Failed to fetch »).
 */
export function describeGenerationError(err: Error): { code: AgentErrorCode; message: string; advice: string } {
  const parsed = parseAgentError(err.message);
  if (parsed.code !== "unknown") return parsed;
  return { code: "unknown", message: messageUtilisateur(err, MESSAGES.unknown), advice: ADVICE.unknown };
}
