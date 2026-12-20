import { useState } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { isGenerationRunning } from "@/lib/generation-activity";
import { type ArticleLink, libraryArticlePath, officialArticleLink } from "@/lib/legal-library/remark-legal-citations";

function OpenArticleButtonInner({ citation, path, first }: { citation: string; path: string; first: boolean }) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  // Quitter l'écran interrompt la rédaction en cours : on prévient d'abord.
  const open = () => (isGenerationRunning() ? setConfirming(true) : navigate(path));
  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label={
          first
            ? `Ouvrir le premier article de « ${citation} » dans la bibliothèque`
            : `Ouvrir l'article « ${citation} » dans la bibliothèque`
        }
        className="ml-1 inline-flex items-center gap-0.5 rounded px-1 align-baseline text-[11.5px] font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <BookOpen className="size-3" strokeWidth={1.5} aria-hidden />
        {first ? "Ouvrir le premier article" : "Ouvrir l'article"}
      </button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        alert
        title="Quitter cet écran ?"
        description="Une réponse est en cours de rédaction. Ouvrir l'article quitte cet écran : la rédaction en cours sera interrompue et son texte partiel ne sera pas gardé."
        confirmLabel="Ouvrir quand même"
        cancelLabel="Rester"
        onConfirm={() => navigate(path)}
      />
    </>
  );
}

/** Pourquoi rien ne s'ouvre : la phrase ne dit que ce qui est sûr. */
const NOT_OPENED = {
  former: "(texte ancien, non ouvert)",
  version: "(version à vérifier, non ouvert)",
  check: "(référence à vérifier, non ouvert)",
} as const;

/**
 * Bouton « Ouvrir l'article » : ouvre la référence citée dans le lecteur de la bibliothèque. Rien d'autre que le code et le
 * numéro reconnus ne part en recherche. Si la référence, ou ce qui l'entoure, n'est pas entièrement reconnu, une mention
 * remplace le bouton : mieux vaut ne rien ouvrir qu'un autre texte.
 */
export function OpenArticleButton({ link }: { link: ArticleLink }) {
  // Hors navigation (aperçu isolé), aucun bouton plutôt qu'un bouton qui ne mène nulle part.
  const inRouter = useInRouterContext();
  if (!inRouter) return null;
  if (link.status !== "open") return <span className="ml-1 text-[11.5px] text-muted-foreground">{NOT_OPENED[link.status]}</span>;
  const path = link.query ? libraryArticlePath(link.query) : null;
  return path ? <OpenArticleButtonInner citation={link.citation} path={path} first={link.first === true} /> : null;
}

/** Bouton d'une source juridique, à partir de sa citation officielle ; rien pour une décision ou une citation absente. */
export function OfficialArticleButton({ citation }: { citation: string | null | undefined }) {
  const link = citation ? officialArticleLink(citation) : null;
  return link && <OpenArticleButton link={link} />;
}
