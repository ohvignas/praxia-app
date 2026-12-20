import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useDownloadProgress } from "@/hooks/useDownloadProgress";
import { LegalPackProgressCard } from "@/components/library/LegalPackProgressCard";
import { useLegalLibraryStatus } from "@/hooks/useLegalLibraryStatus";
import { useCitingDecisionsCapability } from "@/hooks/useCitingDecisionsCapability";
import { LibrarySearchTab } from "@/components/library/LibrarySearchTab";
import { libraryArticleFromParam } from "@/lib/legal-library/remark-legal-citations";
import { LibraryBrowseTab } from "@/components/library/LibraryBrowseTab";
import { LibraryAssistantTab } from "@/components/library/LibraryAssistantTab";
import { LibraryUpdateBanner } from "@/components/library/LibraryUpdateBanner";

/**
 * Bibliothèque juridique = coquille à 3 onglets : **Rechercher** (défaut, filtres
 * avancés + récents + résultats + lecteur), **Parcourir** (sommaire + lecteur),
 * **Assistant** (chat pleine hauteur + historique des conversations). Les onglets
 * ne s'affichent que lorsqu'un pack est installé ; sinon on garde l'état
 * « téléchargement en cours » ou l'invitation à installer un pack.
 */
export function LibraryRoute() {
  const navigate = useNavigate();
  // « Ouvrir l'article » depuis une réponse : ?article=Code du travail L1235-3.
  const [searchParams] = useSearchParams();
  // Relu par la même fonction que le bouton : une adresse forgée (texte libre, nom) ne lance aucune recherche.
  const article = libraryArticleFromParam(searchParams.get("article"));
  // Change à chaque clic, même sur le même article : le lecteur fermé se rouvre.
  const { key: visit } = useLocation();

  const status = useLegalLibraryStatus();
  const download = useDownloadProgress();

  // Auto-refresh : quand une installation de pack vient de se terminer
  // (`download.pack` repasse de non-null à null), on re-fetch le statut pour
  // faire apparaître la coquille à onglets sans que l'utilisateur ait à
  // rafraîchir la bibliothèque à la main.
  const { refresh } = status;
  const wasInstalling = useRef(false);
  useEffect(() => {
    if (download.pack !== null) {
      wasInstalling.current = true;
    } else if (wasInstalling.current) {
      wasInstalling.current = false;
      refresh();
    }
  }, [download.pack, refresh]);

  // Pick jurisdiction from first installed pack once status resolves.
  const firstPack = !status.loading && status.packs && status.packs.length > 0 ? status.packs[0] : undefined;
  // Serveur seul (décision du 20/11/2026) : pour la France, la recherche et la lecture passent par le serveur
  // juridique en ligne. Aucun pack installé n'est requis, et le pack local n'est plus consulté.
  const online = !status.loading && status.online.includes("FR");
  const jurisdictionId = online ? "FR" : (firstPack?.jurisdiction_id ?? null);
  // « Décisions qui citent cet article » : seulement si le serveur juridique l'annonce (index ET visas de décisions).
  const citingDecisions = useCitingDecisionsCapability(online ? jurisdictionId : null);
  // « Parcourir » n'existe pas en ligne : s'il était ouvert quand la bibliothèque passe en ligne, l'écran retombe sur
  // « Rechercher » au lieu de rester sur un onglet disparu (zone vide). L'onglet retenu est remis à « Rechercher » dès le
  // passage en ligne : un retour hors ligne ne rouvre pas « Parcourir » de lui-même.
  const [tab, setTab] = useState("search");
  useEffect(() => {
    if (article) setTab("search");
  }, [article, visit]);
  useEffect(() => {
    if (online) setTab((current) => (current === "browse" ? "search" : current));
  }, [online]);
  const activeTab = online && tab === "browse" ? "search" : tab;

  // Tant que l'état n'est pas connu, on n'affiche pas « non installée » : l'écran clignoterait avant ses onglets.
  if (status.loading) {
    return <div className="flex flex-1 min-h-[640px] bg-background" aria-busy="true" aria-label="Chargement de la bibliothèque" />;
  }

  // Bibliothèque en ligne, ou pack installé : coquille à onglets.
  if ((online || firstPack) && jurisdictionId) {
    return (
      <div className="flex flex-1 min-h-[640px] flex-col bg-background">
        {!online && <LibraryUpdateBanner />}
        {/* Un palier se télécharge encore (jurisprudence) : bandeau de progression
            LIVE (barre + ETA) plutôt qu'un simple texte. Sinon, si la jurisprudence
            est en attente sans event de progression courant, on garde l'avis statique. */}
        {online ? null : download.pack !== null ? (
          <LegalPackProgressCard pack={download.pack} variant="banner" />
        ) : status.caseLawPending ? (
          <div className="border-b border-border bg-muted/40 px-4 py-2">
            <p className="text-[13px] text-muted-foreground">
              Jurisprudence en cours d'installation — recherche limitée aux codes, lois et règlements pour l'instant.
            </p>
          </div>
        ) : null}
        <Tabs value={activeTab} onValueChange={setTab} className="flex flex-1 flex-col min-h-0">
          <div className="border-b border-border px-4 py-2.5">
            <TabsList>
              <TabsTrigger value="search">Rechercher</TabsTrigger>
              {/* Le sommaire n'est pas servi en ligne : l'onglet n'existe qu'avec un pack local. */}
              {!online && <TabsTrigger value="browse">Parcourir</TabsTrigger>}
              <TabsTrigger value="assistant">Assistant</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="search" className="mt-0 hidden flex-1 flex-col min-h-0 data-[state=active]:flex">
            <LibrarySearchTab
              key={article ? visit : ""}
              jurisdictionId={jurisdictionId}
              online={online}
              citingDecisions={citingDecisions}
              {...(article ? { initialArticle: article } : {})}
            />
          </TabsContent>
          {!online && (
            <TabsContent value="browse" className="mt-0 hidden flex-1 flex-col min-h-0 data-[state=active]:flex">
              <LibraryBrowseTab jurisdictionId={jurisdictionId} />
            </TabsContent>
          )}
          <TabsContent value="assistant" className="mt-0 hidden flex-1 flex-col min-h-0 data-[state=active]:flex">
            <LibraryAssistantTab jurisdictionId={jurisdictionId} />
          </TabsContent>
        </Tabs>
      </div>
    );
  }

  // Aucune bibliothèque installée. Si un téléchargement est en cours, on montre la
  // progression plutôt qu'une invitation (sinon l'utilisateur croit qu'il ne se
  // passe rien). Sinon, invitation à installer la bibliothèque.
  return (
    <div className="flex flex-1 min-h-[640px] bg-background">
      <div className="mx-auto w-full max-w-[680px] space-y-6 px-10 pt-16">
        <PageHeader title="Bibliothèque" />
        <div className="space-y-1.5">
          <Input
            type="search"
            disabled
            aria-label="Rechercher un article, une décision…"
            placeholder="Rechercher un article, une décision…"
            className="h-9"
          />
          <p className="text-[13px] text-muted-foreground">
            La recherche s'active dès que la bibliothèque juridique est accessible.
          </p>
        </div>
        {download.pack !== null ? (
          <LegalPackProgressCard pack={download.pack} variant="card" />
        ) : (
          <EmptyState
            icon={BookOpen}
            title="Bibliothèque juridique indisponible"
            description="La bibliothèque juridique (codes, lois, règlements et jurisprudence française) se consulte en ligne. Elle demande une connexion internet et une licence Praxia active."
            action={
              <div className="flex items-center gap-3">
                <Button type="button" onClick={() => navigate("/settings/license")}>
                  Activer ma licence
                </Button>
                <Button type="button" variant="ghost" onClick={() => navigate("/settings/library-settings")}>
                  Gérer la bibliothèque
                </Button>
              </div>
            }
          />
        )}
      </div>
    </div>
  );
}
