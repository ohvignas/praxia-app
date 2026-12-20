import { useNavigate } from "react-router-dom";
import { useCitationDocs } from "@/lib/citations/use-citation-docs";
import { cleanPassage } from "@/lib/citations/find-passage";
import { resolvePieceLabel, type PieceResolution } from "@/lib/citations/resolve-piece";
import { CitationChip } from "./CitationChip";

export const PIECE_NOT_FOUND = "Pièce introuvable dans ce dossier";

interface PieceCitationButtonProps {
  caseId: string | undefined;
  label: string;
  page?: string;
  /** Identifiant exact (résultat d'outil, source) ; sinon résolu par le nom. */
  documentId?: string;
  /** Extrait à surligner à l'ouverture (80 premiers caractères). */
  passage?: string;
}

/**
 * Pastille de pièce citée : ouvre le lecteur de la pièce au passage. Nom inconnu →
 * non cliquable ; nom partagé par deux pièces → ouvre l'onglet Pièces (jamais une au hasard).
 */
export function PieceCitationButton({ caseId, label, page, documentId, passage }: PieceCitationButtonProps) {
  const navigate = useNavigate();
  const { status, docs } = useCitationDocs(caseId);
  if (!caseId) {
    return <CitationChip label={label} {...(page ? { page } : {})} unavailableReason="Ouvrez une affaire pour consulter cette pièce" />;
  }
  // Liste pas encore connue (chargement ou échec) : pastille neutre, aucune affirmation « introuvable ».
  if (status !== "ready") {
    return <CitationChip label={label} {...(page ? { page } : {})} unavailableReason="Vérification de la pièce en cours…" />;
  }
  const resolution: PieceResolution =
    documentId === undefined
      ? resolvePieceLabel(label, docs)
      : docs.some((d) => d.id === documentId)
        ? { status: "found", documentId }
        : { status: "unknown" };

  if (resolution.status === "unknown") {
    return <CitationChip label={label} {...(page ? { page } : {})} unavailableReason={PIECE_NOT_FOUND} />;
  }
  const open = () => {
    if (resolution.status !== "found") {
      navigate(`/cases/${caseId}/pieces`);
      return;
    }
    const cleaned = passage ? cleanPassage(passage) : "";
    const q = cleaned ? `?passage=${encodeURIComponent(cleaned)}` : "";
    navigate(`/cases/${caseId}/pieces/${resolution.documentId}${q}`);
  };
  return <CitationChip label={label} {...(page ? { page } : {})} onOpen={open} />;
}
