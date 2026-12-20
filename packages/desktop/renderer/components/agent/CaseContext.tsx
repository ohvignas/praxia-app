import { useAssistantInstructions } from "@assistant-ui/react";

const MAX_LIST = 12;

export type CaseContextClient = {
  kind: string;
  contact: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  notes: string | null;
};

/**
 * Fiche live du dossier ouvert, injectée dans le system prompt (même sens que
 * formatCaseBrief, sans import serveur).
 */
export function CaseContext(props: {
  reference: string;
  clientName: string;
  matter: string;
  stageLabel: string;
  pieceNames: string[];
  piecesCount: number;
  clientDetail: CaseContextClient | null;
}) {
  const client = props.clientDetail;
  const clientLine = client
    ? `Client : ${props.clientName}` +
      ` · ${client.kind === "company" ? "société" : "personne"}` +
      (client.contact ? ` · contact ${client.contact}` : "") +
      (client.phone ? ` · ${client.phone}` : "") +
      (client.email ? ` · ${client.email}` : "") +
      (client.city ? ` · ${client.city}` : "") +
      (client.notes ? ` — notes : ${client.notes.slice(0, 200)}` : "")
    : "Client inconnu.";
  const listed = props.pieceNames.slice(0, MAX_LIST);
  const extra = Math.max(0, props.pieceNames.length - listed.length);
  const piecesLine =
    props.piecesCount === 0
      ? "Pièces : 0 pièce."
      : `Pièces (${props.piecesCount}) : ${listed.join(", ")}${extra ? ` (+${extra})` : ""}`;

  useAssistantInstructions(
    [
      `Référence : ${props.reference}`,
      `Objet : ${props.matter}`,
      `Étape : ${props.stageLabel}`,
      clientLine,
      piecesLine,
      "Quand l'avocat dit « ce dossier », il s'agit de celui-ci.",
    ].join("\n"),
  );
  return null;
}
