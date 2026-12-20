import { generateText } from "ai";
import { agentModelConfigFor, createAgentModel } from "../agent/model";
import type { ChatBackend } from "../../../../llm/chat-backend.js";

const TITLE_MAX = 60;

export interface TitleTurn {
  role: "user" | "assistant";
  text: string;
}

export function buildTitlePrompt(turns: TitleTurn[]): string {
  const first = turns.find((t) => t.role === "user");
  const convo = first ? `Utilisateur: ${first.text}` : "";
  return (
    "Donne un TITRE court (3 à 6 mots, sans guillemets, sans ponctuation finale) " +
    "résumant le sujet de cette conversation juridique, d'après la première question. Réponds UNIQUEMENT par le titre.\n\n" +
    convo
  );
}

export function sanitizeTitle(raw: string): string {
  const t = raw.replace(/^["'\s]+|["'\s.]+$/g, "").replace(/\s+/g, " ").trim();
  if (!t) return "Nouvelle conversation";
  return t.length > TITLE_MAX ? t.slice(0, TITLE_MAX).trimEnd() : t;
}

/** Titre de repli : début de la première question, une ligne, 60 caractères max, coupé au mot. */
export function fallbackTitle(firstUserText: string): string {
  const t = firstUserText.replace(/\s+/g, " ").trim();
  if (!t) return "Nouvelle conversation";
  if (t.length <= TITLE_MAX) return t.replace(/[\s.,;:!?]+$/, "") || t;
  const cut = t.slice(0, TITLE_MAX + 1);
  const space = cut.lastIndexOf(" ");
  const base = space > 0 ? cut.slice(0, space) : t.slice(0, TITLE_MAX);
  return base.replace(/[\s.,;:!?]+$/, "");
}

/** Appel modèle non-streaming (moteur résolu : local ou en ligne). Lève si le modèle échoue (le handler retombe sur la troncature). */
export async function generateTitleFromTurns(turns: TitleTurn[], backend: ChatBackend): Promise<string> {
  const model = createAgentModel(agentModelConfigFor(backend));
  const { text } = await generateText({ model, prompt: buildTitlePrompt(turns) });
  return sanitizeTitle(text);
}
