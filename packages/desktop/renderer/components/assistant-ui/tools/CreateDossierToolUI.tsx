import { makeAssistantToolUI } from "@assistant-ui/react";
import { StoppedActionNotice, stoppedActionNotice } from "./stopped-action";

type Args = { title: string; clientName?: string };
type Result = { dossierId: string; title: string };

export const CreateDossierToolUI = makeAssistantToolUI<Args, Result>({
  toolName: "creer_dossier",
  render: ({ args, result, status, approval, respondToApproval, toolCallId }) => {
    // 1) Approbation en attente : carte de validation avant exécution.
    if (approval && approval.approved === undefined) {
      return (
        <div className="my-1 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <div className="font-medium text-foreground">
            Praxia veut créer l'affaire{" "}
            <span className="font-semibold">{args?.title}</span>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => respondToApproval({ approved: true })}
              className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90"
            >
              Valider
            </button>
            <button
              type="button"
              onClick={() => respondToApproval({ approved: false, reason: "Refusé par l'avocat" })}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              Refuser
            </button>
          </div>
        </div>
      );
    }
    // 2) Refusé : pas d'exécution.
    if (approval && approval.approved === false) {
      return (
        <div className="my-1 rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground">
          Création de l'affaire refusée.
        </div>
      );
    }
    // 3) Validée puis « Arrêter » : issue réelle de l'écriture (réponse de /stop), texte neutre à défaut.
    if (stoppedActionNotice({ approval, result, status })) {
      return <StoppedActionNotice title={`Création de l'affaire ${args?.title ?? ""}`.trim()} toolCallId={toolCallId} />;
    }
    // 4) En cours / 5) Résultat : comportement existant inchangé.
    if (status.type === "running" || !result) {
      return (
        <div className="my-1 flex items-center gap-2 rounded-md border border-border bg-card/50 px-3 py-1.5 text-sm text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60" />
          Création de l'affaire <span className="font-medium text-foreground">{args?.title}</span>…
        </div>
      );
    }
    return (
      <div className="my-1 rounded-lg border border-border bg-card p-3 text-sm">
        <span className="font-medium text-foreground">Affaire créée</span>
        <span className="text-muted-foreground"> · {result.title}</span>
      </div>
    );
  },
});
