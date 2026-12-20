import * as React from "react";
import {
  Building2,
  Database,
  Handshake,
  Landmark,
  MessagesSquare,
  Receipt,
  RefreshCw,
  Scale,
  ScrollText,
  ShieldCheck,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatDateShortFr } from "@/lib/format-date-fr";
import type { LegalApiHealthResult } from "../../praxia-bridge.d";
import {
  FAMILY_LABELS,
  FAMILY_ORDER,
  libraryRowsOf,
  libraryTotalsFromRows,
  type LibraryFamily,
  type LibraryRow,
} from "./legal-library-rows";

const FAMILY_ICONS: Record<LibraryFamily, LucideIcon> = {
  lois: ScrollText,
  judiciaire: Scale,
  administrative: Building2,
  constitutionnel: Landmark,
  conventions: Handshake,
  fiscal: Receipt,
  cnil: ShieldCheck,
  parlement: MessagesSquare,
  autres: Database,
};

/** Au-delà de ce nombre de bases, les rangées sont regroupées par famille. */
const GROUP_ABOVE = 6;

/** Colonnes partagées par l'en-tête et les rangées : nom · documents · date courte · pastille et âge. */
const GRID = "grid-cols-[minmax(0,1fr)_3.75rem_5rem_7.75rem]";
const GRID_WITH_ICON = "grid-cols-[auto_minmax(0,1fr)_3.75rem_5rem_7.75rem]";

const NUMBER_FR = new Intl.NumberFormat("fr-FR");
export const formatCount = (n: number): string => NUMBER_FR.format(n).replace(/[\u202f\u00a0]/g, " ");

function ageLabel(days: number): string {
  if (days === 0) return "aujourd'hui";
  return `il y a ${days} jour${days > 1 ? "s" : ""}`;
}

/**
 * Tableau de la bibliothèque juridique en ligne, calculé sur `/health` : une rangée par base servie (titre public,
 * description, sigle, documents, date et fraîcheur selon le seuil de la veille). Hors ligne : état vide et « Réessayer ».
 * Générique : prévu pour l'accueil et, plus tard, Réglages › Bibliothèque.
 */
export function LegalLibraryTable({
  health,
  now = new Date(),
  onRetry,
  listClassName,
  headerAction,
}: {
  /** `null` : réponse attendue. */
  health: LegalApiHealthResult | null;
  now?: Date;
  onRetry?: () => void;
  /** Hauteur bornée de la liste (défilement interne déclaré au contrôle de l'aperçu). */
  listClassName?: string;
  /** Action à droite de la ligne de synthèse (ex. « Masquer les bases »). */
  headerAction?: React.ReactNode;
}) {
  const rows = libraryRowsOf(health, now);
  const totals = libraryTotalsFromRows(rows);

  if (health === null) {
    return (
      <p data-testid="library-table-loading" className="text-sm text-muted-foreground">
        Chargement de la liste…
      </p>
    );
  }

  if (totals === null) {
    return (
      <div
        data-testid="pack-bases-offline"
        className="flex items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground"
      >
        <WifiOff className="size-5 shrink-0" strokeWidth={1.5} aria-hidden />
        <p className="flex-1">Liste indisponible hors ligne.</p>
        {headerAction}
        {onRetry ? (
          <Button variant="outline" size="sm" className="h-7" onClick={onRetry}>
            <RefreshCw className="size-3.5" strokeWidth={1.5} aria-hidden />
            Réessayer
          </Button>
        ) : null}
      </div>
    );
  }

  const grouped = rows.length > GROUP_ABOVE;
  const families = FAMILY_ORDER.filter((f) => rows.some((r) => r.family === f));

  return (
    <div
      data-testid="legal-library-table"
      className="space-y-2 duration-200 animate-in fade-in-0 slide-in-from-top-1 motion-reduce:animate-none"
    >
      <div className="flex items-center gap-3">
        <p data-testid="library-summary" className="flex-1 truncate text-xs text-muted-foreground">
          {`${totals.bases} base${totals.bases > 1 ? "s" : ""} · `}
          <span title={totals.uncounted > 0 ? `${totals.uncounted} sans décompte` : undefined}>
            {`${formatCount(totals.documents)} documents`}
          </span>
          {totals.lastUpdate ? ` · à jour au ${formatDateShortFr(totals.lastUpdate)}` : null}
        </p>
        {headerAction}
      </div>
      <div
        data-testid="pack-bases"
        data-apercu-defilement="bases"
        tabIndex={0}
        aria-label="Bases de la bibliothèque juridique"
        className={cn(
          "overflow-y-auto rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          listClassName,
        )}
      >
        <div
          data-testid="library-columns"
          className={cn(
            "sticky top-0 z-10 grid items-center gap-x-3 border-b bg-card px-3 text-[11px] leading-4 text-muted-foreground",
            grouped ? GRID : GRID_WITH_ICON,
          )}
        >
          <span className={grouped ? undefined : "col-span-2"}>Base</span>
          <span className="text-right">Documents</span>
          <span className="col-span-2">Mise à jour</span>
        </div>
        {grouped ? (
          families.map((f) => {
            const Icon = FAMILY_ICONS[f];
            return (
              <section key={f} aria-label={FAMILY_LABELS[f]} className="border-b last:border-b-0">
                <h3 className="flex items-center gap-1.5 border-b bg-muted/30 px-3 py-0.5 text-[11px] font-medium uppercase leading-4 tracking-wide text-muted-foreground">
                  <Icon className="size-3 shrink-0" strokeWidth={1.5} aria-hidden />
                  {FAMILY_LABELS[f]}
                </h3>
                <ul className="divide-y">
                  {rows
                    .filter((r) => r.family === f)
                    .map((r) => (
                      <Row key={r.id} row={r} />
                    ))}
                </ul>
              </section>
            );
          })
        ) : (
          <ul className="divide-y">
            {rows.map((r) => (
              <Row key={r.id} row={r} withIcon />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Infobulle du nom : titre et description (la rangée tient sur une ligne, cf. 7 rangées à 1024×700). */
function rowDetail(row: LibraryRow): string {
  return [row.title, row.description].filter(Boolean).join(" · ");
}

function Row({ row, withIcon = false }: { row: LibraryRow; withIcon?: boolean }) {
  const Icon = FAMILY_ICONS[row.family];
  return (
    <li
      data-testid={`library-row-${row.id}`}
      data-freshness={row.freshness}
      className={cn(
        "grid items-center gap-x-3 px-3 py-0.5 text-sm leading-5 transition-colors hover:bg-muted/50",
        withIcon ? GRID_WITH_ICON : GRID,
      )}
    >
      {withIcon ? <Icon className="size-4 text-muted-foreground" strokeWidth={1.5} aria-hidden /> : null}
      <p className="truncate" title={rowDetail(row)}>
        <span className="font-medium">{row.title}</span>
        {row.sigle ? <span className="ml-1.5 text-xs text-muted-foreground">{row.sigle}</span> : null}
      </p>
      <div className="text-right tabular-nums">
        {row.documents === null ? (
          <span title="décompte indisponible" aria-label="décompte indisponible" className="text-muted-foreground">
            —
          </span>
        ) : (
          formatCount(row.documents)
        )}
      </div>
      {row.lastUpdate === null || row.ageDays === null ? (
        <span title="date indisponible" aria-label="date indisponible" className="text-xs text-muted-foreground">
          —
        </span>
      ) : (
        <span data-testid="row-date" className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {formatDateShortFr(row.lastUpdate)}
        </span>
      )}
      {row.lastUpdate === null || row.ageDays === null ? (
        <span aria-hidden />
      ) : (
        <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              row.freshness === "fresh" ? "bg-success" : row.freshness === "stale" ? "bg-warning" : "bg-muted-foreground/50",
            )}
          />
          <span
            data-testid="row-age"
            title={
              row.freshness === "stale"
                ? `Mise à jour plus ancienne que prévu pour cette base (attendue toutes les ${row.maxHours} h)`
                : undefined
            }
          >
            {row.freshness === "stale" ? ageLabel(row.ageDays) : `${row.freshness === "fresh" ? "à jour · " : ""}${ageLabel(row.ageDays)}`}
          </span>
        </span>
      )}
    </li>
  );
}
