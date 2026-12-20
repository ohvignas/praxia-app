import type { ReactNode } from "react";
import { makeAssistantToolUI, useAuiState } from "@assistant-ui/react";
import { isRepeatedStep } from "@/lib/agent/repeated-step";
import { PieceCitationButton } from "@/components/citations/PieceCitationButton";
import { useAgentScopeCaseId } from "@/components/agent/PraxiaAgentRuntime";

type StepStatus = { type: string };
type PieceHit = { documentId?: string | undefined; sourceLabel: string; pageRange: string | null; snippet: string };

function Step({ children }: { children: ReactNode }) {
  return (
    <div className="my-1 rounded-md border border-border bg-card/50 px-3 py-1.5 text-xs text-muted-foreground">
      {children}
    </div>
  );
}

function Running({ children }: { children: ReactNode }) {
  return (
    <Step>
      <span className="flex items-center gap-2">
        <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60" />
        {children}
      </span>
    </Step>
  );
}

/** Vrai quand cette étape répète l'étape précédente du même message (rien à afficher). */
function useIsRepeatedStep(toolCallId: string): boolean {
  return useAuiState((s) => isRepeatedStep(s.message.content as never, toolCallId));
}

const isRunning = (status: StepStatus, result: unknown) => status.type === "running" || !result;

/** Étape « fiche de l'affaire » (exportée pour les tests). */
export function ConsulterAffaireStep({ status, result }: { status: StepStatus; result?: unknown }) {
  if (isRunning(status, result)) return <Running>Lecture de la fiche de l'affaire…</Running>;
  return <Step>Fiche de l'affaire lue</Step>;
}

/** Étape « recherche dans les pièces » + une pastille par pièce trouvée. */
export function ChercherDansDossierStep({
  args,
  result,
  status,
}: {
  args?: { query?: string } | undefined;
  result?: { count?: number; results?: PieceHit[] } | undefined;
  status: StepStatus;
}) {
  const caseId = useAgentScopeCaseId();
  if (isRunning(status, result) || !result) {
    return <Running>Recherche dans les pièces : « {args?.query ?? ""} »…</Running>;
  }
  const hits = result.results ?? [];
  const count = result.count ?? hits.length;
  // Une pastille par pièce (premier extrait rencontré), jamais deux pour le même document.
  const byPiece = new Map<string, PieceHit>();
  const keyOf = (h: PieceHit) => h.documentId ?? h.sourceLabel;
  for (const h of hits) if (!byPiece.has(keyOf(h))) byPiece.set(keyOf(h), h);
  return (
    <Step>
      <p>{count} passage(s) trouvé(s)</p>
      {byPiece.size > 0 ? (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {[...byPiece.entries()].map(([key, h]) => (
            <PieceCitationButton
              key={key}
              caseId={caseId}
              label={h.sourceLabel}
              {...(h.documentId ? { documentId: h.documentId } : {})}
              passage={h.snippet}
              {...(h.pageRange ? { page: h.pageRange } : {})}
            />
          ))}
        </div>
      ) : null}
    </Step>
  );
}

/** Étape « lecture d'une pièce ». */
export function LirePieceStep({
  args,
  result,
  status,
}: {
  args?: { piece?: string } | undefined;
  result?: { found?: boolean; sourceLabel?: string; part?: number; partCount?: number } | undefined;
  status: StepStatus;
}) {
  if (isRunning(status, result) || !result) return <Running>Lecture de la pièce {args?.piece ?? ""}…</Running>;
  if (!result.found) return <Step>Pièce introuvable dans ce dossier</Step>;
  return (
    <Step>
      Pièce lue : {result.sourceLabel} (partie {result.part}/{result.partCount})
    </Step>
  );
}

export const ConsulterAffaireToolUI = makeAssistantToolUI<Record<string, never>, unknown>({
  toolName: "consulter_affaire",
  render: function ConsulterAffaireRender({ toolCallId, result, status }) {
    return useIsRepeatedStep(toolCallId) ? null : <ConsulterAffaireStep status={status} result={result} />;
  },
});

export const ChercherDansDossierToolUI = makeAssistantToolUI<
  { query: string },
  { count?: number; results?: PieceHit[] }
>({
  toolName: "chercher_dans_ce_dossier",
  render: function ChercherDansDossierRender({ toolCallId, args, result, status }) {
    return useIsRepeatedStep(toolCallId) ? null : (
      <ChercherDansDossierStep args={args} result={result} status={status} />
    );
  },
});

export const LirePieceToolUI = makeAssistantToolUI<
  { piece: string },
  { found?: boolean; sourceLabel?: string; part?: number; partCount?: number }
>({
  toolName: "lire_piece",
  render: function LirePieceRender({ toolCallId, args, result, status }) {
    return useIsRepeatedStep(toolCallId) ? null : <LirePieceStep args={args} result={result} status={status} />;
  },
});

/** Les trois étapes d'outil de l'affaire ouverte, à monter une fois sous le runtime. */
export function CaseToolsUI() {
  return (
    <>
      <ConsulterAffaireToolUI />
      <ChercherDansDossierToolUI />
      <LirePieceToolUI />
    </>
  );
}
