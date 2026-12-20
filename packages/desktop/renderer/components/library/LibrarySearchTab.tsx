import { useEffect, useRef, useState } from "react";
import { Search, SlidersHorizontal, Clock, FileText, BadgeCheck, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CitingDecisions } from "@/components/library/CitingDecisions";
import { TocRailSkeleton } from "@/components/library/TocRailSkeleton";
import { useLegalLibrarySearch } from "@/hooks/useLegalLibrarySearch";
import { useRecents } from "@/hooks/useRecents";
import {
  AdvancedSearchFilters,
  EMPTY_FILTERS,
  type LibrarySearchFilterState,
} from "@/components/library/AdvancedSearchFilters";
import { LibraryReader } from "@/components/library/LibraryReader";
import { LibraryStatsHeader } from "@/components/library/LibraryStatsHeader";
import { isCitedArticle, parseArticleQuery, versionRank } from "@/lib/legal-library/legal-citation-link";

export interface LibrarySearchTabProps {
  /** Juridiction du pack installé (scope de la recherche). */
  jurisdictionId: string;
  /** Bibliothèque en ligne : recherche par le serveur juridique, filtres de date seulement, pas de statistiques. */
  online?: boolean;
  /**
   * Bouton « Décisions qui citent cet article » : affiché seulement si le serveur juridique annonce la capacité (lue par
   * la route). `LibraryRoute` le passe toujours.
   */
  citingDecisions?: boolean;
  /**
   * Référence à ouvrir (« article L1235-3 du Code du travail »), venue d'un bouton « Ouvrir l'article » : la recherche est
   * pré-remplie et le lecteur s'ouvre sur cet article exact ; s'il n'est pas dans les résultats, l'écran le dit et n'ouvre rien.
   */
  initialArticle?: string;
}

function isUpcoming(hit: { citation: string; notice?: string }): boolean {
  return /version à venir/i.test(`${hit.citation} ${hit.notice ?? ""}`);
}

function sameArticle<T extends { citation: string }>(hits: readonly T[], reference: string): T[] {
  const wanted = parseArticleQuery(reference);
  return wanted ? hits.filter((h) => isCitedArticle(h.citation, wanted)) : [];
}

/**
 * Résultat qui correspond exactement à la référence demandée (même code, même numéro) et qui est en vigueur, sinon rien : une
 * version à venir, modifiée, abrogée ou annulée ne s'ouvre jamais d'office.
 */
function matchingArticle<T extends { citation: string; notice?: string }>(hits: readonly T[], reference: string): T | undefined {
  const same = sameArticle(hits, reference).filter((h) => versionRank(h) < 2);
  return same.sort((a, b) => versionRank(a) - versionRank(b))[0];
}

/** Aujourd'hui au format YYYY-MM-DD (pour `inForceOnly → toDate=today`). */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Onglet « Rechercher » (par défaut) : barre de recherche + filtres avancés
 * (repliables) ; écran d'accueil (recherches récentes + derniers articles) quand
 * la requête est vide ; liste de résultats sinon. Ouvre `LibraryReader` en
 * remplacement de la liste. Enregistre recherches et articles consultés.
 */
// « Décisions qui citent » n'a de sens que pour un article (LEGI ou KALI), pas pour une décision.
const ARTICLE_ID_RE = /^(?:(?:legi|kali):|dila-legi-)?(?:LEGIARTI|KALIARTI)\d{12}$/;

export function LibrarySearchTab({
  jurisdictionId,
  online = false,
  citingDecisions = true,
  initialArticle,
}: LibrarySearchTabProps) {
  const [query, setQuery] = useState(initialArticle ?? "");
  const [filters, setFilters] = useState<LibrarySearchFilterState>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);

  const { searches, articles, recordSearch, recordArticle } = useRecents();

  // `inForceOnly` mappe à `toDate = aujourd'hui` au moment de construire les
  // filtres API (la logique ne vit pas dans le composant filtres).
  // En ligne, seuls les filtres de date existent : les deux autres ne sont ni affichés ni envoyés.
  const apiFilters = {
    codeTitle: online ? "" : filters.codeTitle,
    fromDate: filters.fromDate,
    // Hors ligne (pack local) : « en vigueur uniquement » pose la date du jour comme date de fin. En ligne la case
    // est masquée et n'a aucun effet : pour le serveur, une date de fin borne la date du texte, pas sa vigueur.
    toDate: !online && filters.inForceOnly && filters.toDate === "" ? today() : filters.toDate,
  };
  const { hits, loading, error, notice, retryable, subscribe, retry } = useLegalLibrarySearch(
    jurisdictionId,
    query,
    online ? [] : filters.sourceKinds,
    apiFilters,
    online ? "online" : "local",
  );

  // Référence demandée : le lecteur s'ouvre une seule fois sur l'article trouvé (fermé, il ne se rouvre pas).
  const articleHandled = useRef(!initialArticle);
  useEffect(() => {
    if (articleHandled.current || !initialArticle || query !== initialArticle || hits.length === 0) return;
    articleHandled.current = true;
    const hit = matchingArticle(hits, initialArticle);
    if (hit) {
      const id = hit.documentId ?? hit.id;
      recordArticle({ id, title: hit.title, citation: hit.citation });
      setSelectedDocumentId(id);
    }
  }, [hits, initialArticle, query, recordArticle]);

  const wantedArticle = initialArticle && query === initialArticle ? parseArticleQuery(initialArticle) : null;
  const articleMissing = wantedArticle !== null && !loading && !error && !matchingArticle(hits, query);
  const otherVersions = articleMissing ? sameArticle(hits, query) : [];
  const onlyUpcoming = otherVersions.length > 0 && otherVersions.every(isUpcoming);

  const searchActive = query.trim().length >= 2;
  // Bibliothèque en ligne : références exactes reconnues par le serveur (citation seule) ⇒ une carte chacune, en tête.
  const exacts = online ? hits.filter((h) => h.exactReference === true) : [];
  const others = exacts.length > 0 ? hits.filter((h) => !exacts.includes(h)) : hits;

  // Relance une recherche depuis un chip « récent » : remplit l'input + l'enregistre.
  const runRecentSearch = (q: string): void => {
    setQuery(q);
    recordSearch(q);
  };

  // Ouvre un article : enregistre dans les récents puis affiche le lecteur.
  const openArticle = (article: { id: string; title: string; citation: string }): void => {
    recordArticle(article);
    setSelectedDocumentId(article.id);
  };

  // ── Lecteur ouvert : remplace la liste. ────────────────────────────────────
  if (selectedDocumentId !== null) {
    return (
      <LibraryReader
        jurisdictionId={jurisdictionId}
        documentId={selectedDocumentId}
        onClose={() => setSelectedDocumentId(null)}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 py-6">
      {/* En-tête titre + stats du pack : accueil uniquement (laisse la place aux résultats). */}
      {!searchActive && !online && <LibraryStatsHeader jurisdictionId={jurisdictionId} />}
      {/* En ligne : pas de statistiques (le serveur n'en publie pas encore par type de source). */}
      {!searchActive && online && (
        <p className="px-1 text-[13px] text-muted-foreground">
          Bibliothèque juridique en ligne. La recherche interroge le serveur juridique Praxia ; votre question est envoyée sans nom
          ni donnée personnelle.
        </p>
      )}

      {/* Barre de recherche + bascule filtres */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            size={14}
            strokeWidth={1.5}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            aria-label="Rechercher dans la bibliothèque"
            placeholder="Rechercher article, arrêt, convention…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Fix « Recherches récentes » jamais enregistrées : recordSearch
              // n'était appelé que par les chips récents, jamais à la saisie.
              if (e.key === "Enter" && query.trim().length >= 2) recordSearch(query.trim());
            }}
            className="w-full h-10 pl-9 pr-3 rounded-md border border-border bg-card text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <button
          type="button"
          aria-pressed={showFilters}
          onClick={() => setShowFilters((v) => !v)}
          className={`h-10 px-3 inline-flex items-center gap-1.5 rounded-md border text-[12.5px] font-medium transition-colors ${
            showFilters
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-muted-foreground hover:bg-muted"
          }`}
        >
          <SlidersHorizontal size={14} strokeWidth={1.5} />
          Filtres
        </button>
      </div>

      {showFilters && <AdvancedSearchFilters value={filters} onChange={setFilters} online={online} />}

      {searchActive ? (
        /* Résultats. */
        <div className="flex flex-col">
          <div className="px-1 pb-2 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
            Résultats
          </div>
          {notice && !loading && (
            <p role="status" className="mb-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-[12.5px] text-foreground">
              {notice}
            </p>
          )}
          {articleMissing && (
            <p role="status" className="mb-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-[12.5px] text-foreground">
              L'article {wantedArticle.articleRef} du {wantedArticle.codeTitle}{" "}
              {onlyUpcoming
                ? "n'a été trouvé que dans une version à venir, pas encore en vigueur : elle n'est pas ouverte d'office."
                : otherVersions.length > 0
                  ? "n'a pas été trouvé dans sa version en vigueur. La liste ci-dessous contient une autre version (modifiée, abrogée, annulée…) : elle n'est pas ouverte d'office."
                  : "n'a pas été trouvé par la recherche."}
              {otherVersions.length === 0 && hits.length > 0 && " Les résultats ci-dessous sont d'autres textes."}
            </p>
          )}
          {loading ? (
            <TocRailSkeleton />
          ) : hits.length > 0 ? (
            <div className="flex flex-col gap-3">
              {exacts.map((exact) => (
                <Card key={exact.id}>
                  <CardContent className="flex flex-col gap-2 p-4">
                    <div>
                      <StatusBadge tone="info" icon={BadgeCheck}>Référence exacte</StatusBadge>
                    </div>
                    <button
                      type="button"
                      onClick={() => openArticle({ id: exact.documentId ?? exact.id, title: exact.title, citation: exact.citation })}
                      className="block w-full rounded-md text-left hover:underline"
                    >
                      <span className="block text-[14px] font-semibold text-foreground">{exact.title}</span>
                      {exact.citation && <span className="block text-[12px] text-muted-foreground">{exact.citation}</span>}
                    </button>
                    {exact.notice && (
                      <div>
                        <StatusBadge tone="warning" icon={CalendarClock}>{exact.notice}</StatusBadge>
                      </div>
                    )}
                    {exact.text && <p className="text-[12.5px] leading-snug text-muted-foreground">{exact.text}</p>}
                    {citingDecisions && ARTICLE_ID_RE.test(exact.documentId ?? exact.id) && (
                      <CitingDecisions jurisdictionId={jurisdictionId} documentId={exact.documentId ?? exact.id} onOpen={openArticle} />
                    )}
                  </CardContent>
                </Card>
              ))}
              {others.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {others.map((hit) => {
                    const docId = hit.documentId ?? hit.id;
                    return (
                      <li key={hit.id}>
                        <button
                          type="button"
                          onClick={() => openArticle({ id: docId, title: hit.title, citation: hit.citation })}
                          className="block w-full rounded-md border border-transparent px-3 py-2.5 text-left hover:bg-muted"
                        >
                          <span className="block text-[13px] font-medium text-foreground">{hit.title}</span>
                          {hit.citation && (
                            <span className="block text-[11.5px] text-muted-foreground">{hit.citation}</span>
                          )}
                          {hit.notice && (
                            <span className="mt-1 block">
                              <StatusBadge tone="warning" icon={CalendarClock}>{hit.notice}</StatusBadge>
                            </span>
                          )}
                          {hit.text && (
                            <span className="mt-0.5 block line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">
                              {hit.text}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : error ? (
            <div role="alert" className="flex flex-col items-start gap-2 px-1 py-3">
              <p className="text-[12.5px] text-foreground">{error}</p>
              {retryable && (
                <Button type="button" size="sm" variant="outline" onClick={retry}>
                  Réessayer
                </Button>
              )}
              {subscribe && (
                <Button type="button" size="sm" variant="outline" onClick={() => void window.praxia?.openPortal?.("/#tarifs")}>
                  Voir les abonnements
                </Button>
              )}
            </div>
          ) : (
            <p className="px-1 py-3 text-[12.5px] text-muted-foreground">Aucun résultat.</p>
          )}
        </div>
      ) : (
        /* Écran d'accueil : recherches récentes + derniers articles consultés. */
        <div className="flex flex-col gap-6">
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Clock size={12} strokeWidth={1.5} /> Recherches récentes
            </div>
            {searches.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {searches.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => runRecentSearch(q)}
                    className="rounded-md border border-border bg-card px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-muted"
                  >
                    {q}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[12.5px] text-muted-foreground">
                Vos recherches récentes apparaîtront ici.
              </p>
            )}
          </section>

          <section>
            <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              <FileText size={12} strokeWidth={1.5} /> Derniers articles consultés
            </div>
            {articles.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {articles.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => openArticle(a)}
                      className="block w-full rounded-md border border-border px-3 py-2.5 text-left hover:bg-muted"
                    >
                      <span className="block text-[13px] font-medium text-foreground">{a.title}</span>
                      {a.citation && (
                        <span className="block text-[11.5px] text-muted-foreground">{a.citation}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12.5px] text-muted-foreground">
                Les articles que vous ouvrez apparaîtront ici.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
