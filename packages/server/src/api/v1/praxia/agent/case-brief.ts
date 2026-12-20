import type { CaseClientRole } from "../types.js";
import { clientRoleLabel } from "../../openai/system-persona.js";
import { formatDateFr } from "./format-date-fr.js";

export type CaseBriefReason = "no_open_case" | "not_found";

export interface CaseBriefClient {
  name: string;
  kind: string;
  contact: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  notes: string | null;
}

export interface CaseBriefInput {
  reference: string;
  matter: string;
  /** Nom du client porté par l'affaire (repli quand la fiche client est introuvable). */
  clientName?: string | null;
  clientRole?: CaseClientRole | null;
  opposingParty?: string | null;
  court?: string | null;
  stageLabel: string;
  client: CaseBriefClient | null;
  pieceNames: string[];
  openTasks: string[];
  upcomingDeadlines: Array<{ label: string; dueDate: string }>;
  mailSubjects: string[];
  /** Notes d'entretien, déjà triées (plus récente d'abord). Section omise si vide. */
  notes?: Array<{ title: string; metAt: string | null; body: string }>;
}

export interface CaseBriefResult {
  empty: boolean;
  reason?: CaseBriefReason;
  message?: string;
  text: string;
  emptyPieces: boolean;
  unknownClient: boolean;
}

export function noOpenCaseBrief(): CaseBriefResult {
  return {
    empty: true,
    reason: "no_open_case",
    message: "Aucune affaire n'est ouverte. Je n'ai pas de dossier sous les yeux.",
    text: "",
    emptyPieces: true,
    unknownClient: true,
  };
}

export function notFoundBrief(): CaseBriefResult {
  return {
    empty: true,
    reason: "not_found",
    message: "Cette affaire est introuvable.",
    text: "",
    emptyPieces: true,
    unknownClient: true,
  };
}

const MAX_LIST = 12;
const MAX_SMALL = 3;
const MAX_NOTES = 200;
const MAX_INTERVIEW_NOTES = 5;
const MAX_INTERVIEW_NOTE_CHARS = 1500;

export function formatCaseBrief(input: CaseBriefInput): CaseBriefResult {
  const emptyPieces = input.pieceNames.length === 0;
  const unknownClient = input.client === null;
  const pieces = input.pieceNames.slice(0, MAX_LIST);
  const extraPieces = Math.max(0, input.pieceNames.length - pieces.length);
  const representation = [
    input.clientRole
      ? `Partie représentée : ${input.clientName ?? input.client?.name ?? "client inconnu"} (${clientRoleLabel(input.clientRole)})`
      : null,
    input.opposingParty ? `Partie adverse : ${input.opposingParty}` : null,
    input.court ? `Juridiction : ${input.court}` : null,
  ].filter((p): p is string => p !== null);
  const lines = [
    "Affaire ouverte.",
    `Référence : ${input.reference}`,
    `Objet : ${input.matter || "non renseigné"}`,
    ...(representation.length > 0 ? [representation.join(" · ")] : []),
    `Étape : ${input.stageLabel}`,
    unknownClient
      ? "Client inconnu."
      : `Client : ${input.client!.name}` +
        ` · ${input.client!.kind === "company" ? "société" : "personne"}` +
        (input.client!.contact ? ` · contact ${input.client!.contact}` : "") +
        (input.client!.phone ? ` · ${input.client!.phone}` : "") +
        (input.client!.email ? ` · ${input.client!.email}` : "") +
        (input.client!.city ? ` · ${input.client!.city}` : "") +
        (input.client!.notes
          ? ` — notes : ${input.client!.notes.slice(0, MAX_NOTES)}`
          : ""),
    emptyPieces
      ? "Pièces : 0 pièce."
      : `Pièces (${input.pieceNames.length}) : ${pieces.join(", ")}${extraPieces ? ` (+${extraPieces})` : ""}`,
    input.openTasks.length === 0
      ? "Tâches : 0 ouverte."
      : `Tâches ouvertes (${input.openTasks.length}) : ${input.openTasks.slice(0, MAX_SMALL).join(" · ")}`,
    input.upcomingDeadlines.length === 0
      ? emptyPieces
        ? "Échéances saisies dans la fiche : 0."
        : "Échéances saisies dans la fiche : 0 (une date d'audience ou un délai peut figurer dans les pièces : cherche-la avec chercher_dans_ce_dossier avant de conclure)."
      : `Échéances (${input.upcomingDeadlines.length}) : ${input.upcomingDeadlines
          .slice(0, MAX_SMALL)
          .map((d) => `${d.label} (${formatDateFr(d.dueDate)})`)
          .join(" · ")}`,
    input.mailSubjects.length === 0
      ? "Mails liés : 0."
      : `Mails liés (${input.mailSubjects.length}) : ${input.mailSubjects.slice(0, MAX_SMALL).join(" · ")}`,
  ];
  const notes = input.notes ?? [];
  if (notes.length > 0) {
    lines.push(
      `Notes d'entretien (${notes.length}) :`,
      ...notes.slice(0, MAX_INTERVIEW_NOTES).map(
        (n) =>
          `- ${n.title}${n.metAt ? ` (${formatDateFr(n.metAt)})` : ""} : ${n.body.slice(0, MAX_INTERVIEW_NOTE_CHARS) || "(vide)"}`,
      ),
    );
  }
  return { empty: false, text: lines.join("\n"), emptyPieces, unknownClient };
}
