import type { LucideIcon } from "lucide-react";
import type { CaseStatusTone } from "@/lib/fixtures/cases";

export type PieceIngestStatus =
  | "queued"
  | "converting"
  | "chunking"
  | "indexing"
  | "indexed"
  | "failed"
  | "cancelled";

export interface PieceFixture {
  docId: string;
  name: string;
  type: string;
  volume: string;
  category: { tone: CaseStatusTone; icon: LucideIcon; label: string };
  indexedAt: string;
  /** Raw ingestion status (live data only; absent on static fixtures). */
  status?: PieceIngestStatus;
  /** Failure reason when status === "failed". */
  error?: string | null;
  /** ISO creation timestamp — used to compute elapsed processing time. */
  createdAt?: string;
  /** Indexée mais sans texte lisible (document scanné ?) : rien à lire pour l'assistant. */
  noReadableText?: boolean;
  /** Numéro de pièce dans l'affaire (absent sur les données de démonstration). */
  pieceNumber?: number;
  /** Intitulé de la pièce (défaut côté serveur : nom du fichier sans extension). */
  pieceLabel?: string;
}
