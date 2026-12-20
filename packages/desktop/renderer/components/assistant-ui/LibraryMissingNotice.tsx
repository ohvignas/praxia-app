import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Info } from "lucide-react";
import { useLegalLibraryStatus } from "@/hooks/useLegalLibraryStatus";
import { useCaseDetail } from "@/hooks/useCaseDetail";
import { useDownloadProgress } from "@/hooks/useDownloadProgress";

/**
 * Juridiction sélectionnée du cabinet (défaut côté serveur) ; null tant qu'inconnue.
 * `refresh` la relit (changement de pays dans Réglages).
 */
function useCabinetJurisdiction(): { id: string | null; refresh: () => void } {
  const [id, setId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    window.praxia
      ?.getLegalKnowledgeStatus?.()
      .then((s) => {
        if (active) setId(s.selectedJurisdictionId ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tick]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { id, refresh };
}

/**
 * Ligne d'info discrète du composer : sans le pack de la juridiction concernée,
 * l'assistant répond de mémoire et ses références ne sont pas vérifiées dans les textes.
 * Même résolution que le serveur : juridiction du dossier (sinon du cabinet) en portée
 * dossier, juridiction de la bibliothèque ou du cabinet sinon. Aucune juridiction
 * résolue = pas d'alerte. « Installé » = dossier de pack présent côté serveur (existsSync),
 * ici = pack listé par le statut, ou juridiction servie en ligne (`online` du statut). Le schéma de juridiction n'est pas revalidé côté UI.
 * N'installe rien : renvoie vers Réglages › Bibliothèque légale.
 */
export function LibraryMissingNotice({ caseId, jurisdictionId }: { caseId?: string; jurisdictionId?: string }) {
  const { loading, packs, online, refresh: refreshPacks } = useLegalLibraryStatus();
  const { packReady } = useDownloadProgress();
  const caseDetail = useCaseDetail(caseId);
  const { id: cabinetJurisdiction, refresh: refreshCabinet } = useCabinetJurisdiction();

  // Statut figé : on relit les packs ET la juridiction du cabinet à la fin d'une installation
  // (même fenêtre, sans focus) et au retour sur la fenêtre.
  useEffect(() => {
    const refresh = (): void => {
      refreshPacks();
      refreshCabinet();
    };
    if (packReady) refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [packReady, refreshPacks, refreshCabinet]);

  if (loading || packs === null) return null;
  // Pas de repli silencieux sur le cabinet si le dossier charge encore ou n'a pas pu être lu.
  if (caseId && (caseDetail.loading || caseDetail.error)) return null;
  const expected = caseId
    ? (caseDetail.data?.jurisdiction_id ?? cabinetJurisdiction)
    : (jurisdictionId ?? cabinetJurisdiction);
  if (!expected || packs.some((p) => p.jurisdiction_id === expected)) return null;
  // Servie par la bibliothèque juridique en ligne : les réponses y sont vérifiées, aucun pack local n'est attendu.
  if ((online ?? []).includes(expected)) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground"
    >
      <Info size={14} strokeWidth={1.5} className="shrink-0" />
      <span className="flex-1 text-left">
        Bibliothèque juridique non installée : les réponses ne sont pas vérifiées dans les textes.
      </span>
      <Link
        to="/settings/library-settings"
        className="shrink-0 text-foreground underline underline-offset-2 hover:no-underline"
      >
        Ouvrir la bibliothèque
      </Link>
    </div>
  );
}
