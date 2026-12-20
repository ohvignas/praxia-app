import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/EmptyState";
import { AffairesViewToggle, type AffairesViewMode } from "@/components/affaires/AffairesViewToggle";
import {
  AffairesKanban,
  AffairesListTable,
  type AffaireKanbanItem,
} from "@/components/affaires/AffairesKanban";
import { messageUtilisateur } from "@/lib/api/user-message";

export interface AffairesSectionProps {
  affaires: readonly AffaireKanbanItem[];
  onNewAffaire: () => void;
  onReload: () => void;
  showClient?: boolean;
  title?: string;
  error?: Error | null;
  filteredEmpty?: boolean;
}

export function AffairesSection({
  affaires,
  onNewAffaire,
  onReload,
  showClient = false,
  title = "Affaires",
  error = null,
  filteredEmpty = false,
}: AffairesSectionProps) {
  const [view, setView] = useState<AffairesViewMode>("kanban");
  const isEmpty = affaires.length === 0;

  return (
    <section className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-[15px] font-medium text-foreground">{title}</h2>
        <div className="flex items-center gap-2">
          <AffairesViewToggle view={view} onChange={setView} />
          <Button type="button" size="sm" variant="outline" onClick={onNewAffaire}>
            <Plus size={13} strokeWidth={1.5} />
            Nouvelle affaire
          </Button>
        </div>
      </div>

      {error && (
        <EmptyState
          icon={Plus}
          title="Affaires indisponibles"
          description={`Les affaires n'ont pas pu être chargées. ${messageUtilisateur(error)}`}
          action={
            <Button type="button" size="sm" onClick={onReload}>
              Réessayer
            </Button>
          }
        />
      )}

      {!error && filteredEmpty && (
        <EmptyState
          icon={Plus}
          title="Aucun résultat"
          description="Aucune affaire ne correspond à votre recherche."
        />
      )}

      {!error && isEmpty && !filteredEmpty && view === "list" && (
        <EmptyState
          icon={Plus}
          title="Aucune affaire"
          description="Créez une affaire pour organiser vos pièces, l'assistant et la conformité."
          action={
            <Button type="button" size="sm" onClick={onNewAffaire}>
              Nouvelle affaire
            </Button>
          }
        />
      )}

      {!error && !filteredEmpty && (view === "kanban" || affaires.length > 0) && (
        <>
          {isEmpty && view === "kanban" && (
            <p className="text-[13px] text-muted-foreground">
              Aucune affaire pour l&apos;instant — créez-en une, puis glissez-la entre les colonnes pour
              suivre l&apos;avancement.
            </p>
          )}
          {view === "kanban" ? (
            <AffairesKanban affaires={affaires} onStatusChanged={onReload} showClient={showClient} />
          ) : (
            <AffairesListTable affaires={affaires} showClient={showClient} />
          )}
        </>
      )}
    </section>
  );
}
