/** Facettes de source (mappent les `source_kind` du serveur sur des libellés FR). */
const SOURCE_FACETS: { kind: string; label: string }[] = [
  { kind: "statute", label: "Codes & lois" },
  { kind: "case_law", label: "Jurisprudence" },
  { kind: "regulation", label: "Règlements" },
  { kind: "administrative_guidance", label: "Doctrine" },
];

/** État des filtres avancés (remonté au parent ; contrôlé). */
export interface LibrarySearchFilterState {
  /** "statute" | "case_law" | "regulation" | "administrative_guidance" */
  sourceKinds: string[];
  /** "" = pas de filtre */
  codeTitle: string;
  /** "YYYY-MM-DD" ou "" */
  fromDate: string;
  toDate: string;
  /** raccourci → toDate = aujourd'hui au moment de construire les filtres API */
  inForceOnly: boolean;
}

export const EMPTY_FILTERS: LibrarySearchFilterState = {
  sourceKinds: [],
  codeTitle: "",
  fromDate: "",
  toDate: "",
  inForceOnly: false,
};

export interface AdvancedSearchFiltersProps {
  value: LibrarySearchFilterState;
  onChange: (next: LibrarySearchFilterState) => void;
  /**
   * Bibliothèque en ligne : le serveur juridique ne sait filtrer que par date. Les facettes de source et le filtre
   * « code ou titre » sont masqués (jamais envoyés ni ignorés en silence).
   */
  online?: boolean;
}

/**
 * Panneau de filtres avancés de la recherche bibliothèque : facettes de source
 * (multi), code/titre, période (du/au), « en vigueur uniquement ». Composant
 * CONTRÔLÉ (value/onChange). La logique `inForceOnly → toDate=aujourd'hui` vit
 * côté appelant (construction des filtres API), pas ici.
 */
export function AdvancedSearchFilters({ value, onChange, online = false }: AdvancedSearchFiltersProps) {
  const toggleSource = (kind: string): void => {
    const sourceKinds = value.sourceKinds.includes(kind)
      ? value.sourceKinds.filter((k) => k !== kind)
      : [...value.sourceKinds, kind];
    onChange({ ...value, sourceKinds });
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/50 p-3">
      {/* Facettes de source */}
      {!online && <div>
        <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
          Source
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SOURCE_FACETS.map((facet) => {
            const active = value.sourceKinds.includes(facet.kind);
            return (
              <button
                key={facet.kind}
                type="button"
                aria-pressed={active}
                onClick={() => toggleSource(facet.kind)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-muted"
                }`}
              >
                {facet.label}
              </button>
            );
          })}
        </div>
      </div>}

      {/* Code ou titre */}
      {!online && <div>
        <label
          htmlFor="library-filter-code"
          className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Code ou titre
        </label>
        <input
          id="library-filter-code"
          type="text"
          aria-label="Code ou titre"
          placeholder="ex. Code du travail"
          value={value.codeTitle}
          onChange={(e) => onChange({ ...value, codeTitle: e.target.value })}
          className="w-full h-8 px-2.5 rounded-md border border-border bg-card text-[12.5px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
        />
      </div>}

      {/* Période */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label
            htmlFor="library-filter-from"
            className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Du
          </label>
          <input
            id="library-filter-from"
            type="date"
            aria-label="Du"
            value={value.fromDate}
            onChange={(e) => onChange({ ...value, fromDate: e.target.value })}
            className="w-full h-8 px-2.5 rounded-md border border-border bg-card text-[12.5px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <div>
          <label
            htmlFor="library-filter-to"
            className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Au
          </label>
          <input
            id="library-filter-to"
            type="date"
            aria-label="Au"
            value={value.toDate}
            onChange={(e) => onChange({ ...value, toDate: e.target.value })}
            className="w-full h-8 px-2.5 rounded-md border border-border bg-card text-[12.5px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
      </div>

      {/* En vigueur uniquement. En ligne, la case est masquée : le serveur écarte déjà, de lui-même, les normes qui ne
          sont plus en vigueur aujourd'hui, et une date de fin ne veut pas dire « en vigueur ». Une case qui ne change
          rien, ou qui dit autre chose que ce qu'elle fait, serait trompeuse. */}
      {online ? (
        <p className="text-[12.5px] text-muted-foreground">
          En ligne, les normes qui ne sont plus en vigueur aujourd'hui ne sont pas proposées.
        </p>
      ) : (
      <label className="flex items-center gap-2 text-[12.5px] text-foreground">
        <input
          type="checkbox"
          aria-label="En vigueur uniquement"
          checked={value.inForceOnly}
          onChange={(e) => onChange({ ...value, inForceOnly: e.target.checked })}
          className="size-3.5 rounded border-border text-primary focus:ring-ring/40"
        />
        En vigueur uniquement
      </label>
      )}
    </div>
  );
}
