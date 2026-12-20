import { ApiError } from "@/lib/api/client";
import { estServiceMuet } from "@/lib/api/user-message";
import type { PieceFixture } from "@/lib/fixtures/case-pieces";

/** Formats acceptés à l'import — reflet de SUPPORTED_DOCUMENT_EXTENSIONS côté serveur. */
export const ACCEPTED_EXTENSIONS = [".pdf", ".txt", ".md", ".docx", ".csv", ".rtf", ".json", ".png", ".jpg", ".jpeg", ".webp"] as const;

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function hasAcceptedExtension(name: string): boolean {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  return (ACCEPTED_EXTENSIONS as readonly string[]).includes(name.slice(dot).toLowerCase());
}

export const FORMAT_REFUSE = "format non pris en charge";
/** Élément choisi puis déplacé ou supprimé avant l'import. */
export const INTROUVABLE = "introuvable : déplacé ou supprimé depuis le choix";

type FailureKind = "service" | "format" | "size" | "empty" | "security" | "unreadable";

function importFailureKind(err: unknown): FailureKind {
  if (estServiceMuet(err)) return "service";
  const served = err instanceof ApiError ? (err.serverMessage ?? "") : err instanceof Error ? err.message : "";
  if (/unsupported document extension/i.test(served)) return "format";
  if (/exceeds 100MB/i.test(served) || (err instanceof ApiError && err.status === 413)) return "size";
  if (/empty upload/i.test(served)) return "empty";
  if (/^fichier refusé/i.test(served)) return "security";
  return "unreadable";
}

const REASON: Record<FailureKind, string> = {
  service: "le service de Praxia ne répond pas",
  format: FORMAT_REFUSE,
  size: "fichier trop volumineux, 100 Mo au maximum",
  empty: "fichier vide",
  security: "fichier refusé par le contrôle de sécurité",
  unreadable: "le fichier n'a pas pu être lu",
};

const BATCH_CAUSE: Record<FailureKind, string> = {
  service: "le service de Praxia ne répond pas",
  format: "l'un d'eux est dans un format non pris en charge",
  size: "l'un d'eux est trop volumineux (100 Mo au maximum)",
  empty: "l'un d'eux est vide",
  security: "l'un d'eux a été refusé par le contrôle de sécurité",
  unreadable: "l'un d'eux n'a pas pu être lu",
};

/** Raison d'un échec d'import, en français, pour le bilan « Non importée : x (raison) ». */
export function importFailureReason(err: unknown): string {
  return REASON[importFailureKind(err)];
}

/**
 * Import natif : le serveur importe le lot d'un bloc et ne dit pas quel fichier a échoué. Une phrase pour le lot,
 * plutôt que de prêter la même cause à chacun des fichiers.
 */
export function importBatchFailureText(err: unknown): string {
  return `Aucun fichier de ce lot n'a été importé : ${BATCH_CAUSE[importFailureKind(err)]}.`;
}

export interface ImportFailure {
  name: string;
  reason: string;
}

/** « 2 pièces ajoutées. Non importée : archive.zip (format non pris en charge). » */
export function importReportText(added: number, failures: readonly ImportFailure[]): string {
  const parts: string[] = [];
  if (added > 0) parts.push(added === 1 ? "1 pièce ajoutée." : `${added} pièces ajoutées.`);
  if (failures.length > 0) {
    const list = failures.map((f) => `${f.name} (${f.reason})`).join(" ; ");
    parts.push(`${failures.length === 1 ? "Non importée" : "Non importées"} : ${list}.`);
  }
  return parts.join(" ");
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Recherche dans les pièces : intitulé, nom de fichier, numéro (un nombre vise le numéro et le texte). */
export function filterPieces(pieces: readonly PieceFixture[], query: string): readonly PieceFixture[] {
  const q = normalize(query.trim());
  if (q === "") return pieces;
  // Le numéro d'origine est fixé avant de filtrer : la liste filtrée ne renumérote pas à partir de 1.
  return pieces
    .map((piece, index) => (piece.pieceNumber === undefined ? { ...piece, pieceNumber: index + 1 } : piece))
    .filter((piece) => {
      if (/^\d+$/.test(q) && String(piece.pieceNumber) === q) return true;
      return normalize(`${piece.pieceLabel ?? ""} ${piece.name}`).includes(q);
    });
}
