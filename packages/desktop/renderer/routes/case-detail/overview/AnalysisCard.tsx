/**
 * AnalysisCard — shared component for LLM-backed analysis cards.
 *
 * Honesty:
 *  - Shows a "Générer" CTA when no cache exists (idle).
 *  - Shows real streaming output (react-markdown) when done.
 *  - Spinner while loading. Error state if Ollama is down.
 *  - "Régénérer" only shown after a result exists.
 */
import { describeGenerationError } from "@/lib/agent/agent-error";
import { Sparkles, RefreshCw, AlertCircle } from "lucide-react";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { SourcedMarkdown } from "@/components/citations/SourcedMarkdown";
import type { UseCaseAnalysisResult } from "@/hooks/useCaseAnalysis";
import { UnsavedNotice } from "@/components/common/UnsavedNotice";
import { RegenerateAction } from "./RegenerateAction";
import { AnalysisWaiting, StopAnalysisAction, TruncatedAnalysisNotice } from "./AnalysisProgress";

interface AnalysisCardProps {
  title: string;
  cta: string;
  /** Objet de l'action, pour un nom accessible distinct : « la synthèse » → « Générer la synthèse ». */
  subject: string;
  analysis: UseCaseAnalysisResult;
  /** Affaire d'origine : rend les renvois [n] cliquables. */
  caseId?: string | undefined;
}

export function AnalysisCard({ title, cta, subject, analysis, caseId }: AnalysisCardProps) {
  const { content, status, error, elapsedSeconds, generate, abort, truncated, sources, saveFailed, retrySave } = analysis;

  const headerAction =
    status === "done" ? (
      <RegenerateAction subject={subject} onRegenerate={generate} />
    ) : status === "loading" ? (
      <StopAnalysisAction subject={subject} onStop={abort} />
    ) : undefined;

  return (
    <Panel>
      <PanelHeader
        title={title}
        {...(headerAction !== undefined ? { action: headerAction } : {})}
      />
      <div className="px-5 py-4">
        {status === "idle" && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center">
              <Sparkles size={16} strokeWidth={1.5} className="text-muted-foreground" />
            </div>
            <p className="text-[13px] text-muted-foreground">{cta}</p>
            <button
              type="button"
              onClick={generate}
              aria-label={`Générer ${subject}`}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary text-primary-foreground px-3 py-1.5 text-[12.5px] font-medium hover:bg-primary/90 transition-colors"
            >
              <Sparkles size={12} strokeWidth={1.5} />
              Générer
            </button>
          </div>
        )}

        {status === "loading" && (
          <div className="flex flex-col gap-3">
            {content ? (
              <div className="text-[13.5px] leading-relaxed text-foreground prose prose-sm dark:prose-invert max-w-none">
                <SourcedMarkdown text={content} sources={sources} caseId={caseId} />
                <span
                  className="ml-1 inline-block size-1.5 animate-pulse rounded-full bg-muted-foreground/40"
                  aria-hidden="true"
                />
              </div>
            ) : (
              <AnalysisWaiting elapsedSeconds={elapsedSeconds} />
            )}
          </div>
        )}

        {status === "done" && (
          <div className="text-[13.5px] leading-relaxed text-foreground prose prose-sm dark:prose-invert max-w-none">
            <SourcedMarkdown text={content || " "} sources={sources} caseId={caseId} />
            {truncated && <TruncatedAnalysisNotice />}
            {saveFailed && (
              <div className="not-prose mt-3">
                <UnsavedNotice onRetry={retrySave} />
              </div>
            )}
          </div>
        )}

        {status === "error" && (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <AlertCircle size={18} strokeWidth={1.5} className="text-amber-500" />
            <p className="text-[12.5px] text-muted-foreground">
              {error ? describeGenerationError(error).message : "Impossible de générer l'analyse pour le moment."}
            </p>
            <button
              type="button"
              onClick={generate}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-[12px] text-foreground hover:bg-muted transition-colors"
            >
              <RefreshCw size={11} strokeWidth={1.5} />
              Réessayer
            </button>
          </div>
        )}
      </div>
    </Panel>
  );
}
