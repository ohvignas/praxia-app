/**
 * StrengthsCard — Forces & faiblesses.
 *
 * When the LLM output contains "## Forces" and "## Points d'attention" headings,
 * renders them in a two-column split (emerald / amber). Otherwise renders the
 * markdown as-is. Always honest — only shows what the LLM actually returned.
 */
import { Sparkles, RefreshCw, AlertCircle, TrendingUp, AlertTriangle } from "lucide-react";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { SourcedMarkdown } from "@/components/citations/SourcedMarkdown";
import type { UseCaseAnalysisResult } from "@/hooks/useCaseAnalysis";
import { UnsavedNotice } from "@/components/common/UnsavedNotice";
import { RegenerateAction } from "./RegenerateAction";
import { AnalysisWaiting, StopAnalysisAction, TruncatedAnalysisNotice } from "./AnalysisProgress";
import { messageUtilisateur } from "@/lib/api/user-message";

interface StrengthsCardProps {
  analysis: UseCaseAnalysisResult;
  caseId?: string | undefined;
}

function splitSections(markdown: string): { forces: string; points: string } | null {
  const forcesMatch = markdown.match(/##\s*Forces\s*\n([\s\S]*?)(?=##\s*Points d'attention|$)/i);
  const pointsMatch = markdown.match(/##\s*Points d'attention\s*\n([\s\S]*?)$/i);
  if (!forcesMatch || !pointsMatch) return null;
  return {
    forces: (forcesMatch[1] ?? "").trim(),
    points: (pointsMatch[1] ?? "").trim(),
  };
}

export function StrengthsCard({ analysis, caseId }: StrengthsCardProps) {
  const { content, status, error, elapsedSeconds, generate, abort, truncated, sources, saveFailed, retrySave } = analysis;
  const subject = "les forces et faiblesses";

  const headerAction =
    status === "done" ? (
      <RegenerateAction subject={subject} onRegenerate={generate} />
    ) : status === "loading" ? (
      <StopAnalysisAction subject={subject} onStop={abort} />
    ) : undefined;

  const sections = status === "done" || status === "loading" ? splitSections(content) : null;

  return (
    <Panel>
      <PanelHeader
        title="Forces & faiblesses"
        {...(headerAction !== undefined ? { action: headerAction } : {})}
      />
      <div className="px-5 py-4">
        {status === "idle" && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center">
              <Sparkles size={16} strokeWidth={1.5} className="text-muted-foreground" />
            </div>
            <p className="text-[13px] text-muted-foreground">
              Analyser les forces et points d'attention de l'affaire
            </p>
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

        {status === "loading" && !content && <AnalysisWaiting elapsedSeconds={elapsedSeconds} />}

        {(status === "loading" || status === "done") && content && sections ? (
          <div className="grid grid-cols-2 divide-x divide-border">
            {/* Forces — left */}
            <div className="pr-4">
              <div className="flex items-center gap-1.5 mb-2">
                <TrendingUp size={13} strokeWidth={1.5} className="text-emerald-600 dark:text-emerald-400" />
                <span className="text-[12px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Forces
                </span>
              </div>
              <div className="text-[12.5px] leading-relaxed text-foreground prose prose-sm dark:prose-invert max-w-none [&_ul]:space-y-1 [&_li]:text-[12.5px]">
                <SourcedMarkdown text={sections.forces || " "} sources={sources} caseId={caseId} />
              </div>
            </div>
            {/* Points d'attention — right */}
            <div className="pl-4">
              <div className="flex items-center gap-1.5 mb-2">
                <AlertTriangle size={13} strokeWidth={1.5} className="text-amber-600 dark:text-amber-400" />
                <span className="text-[12px] font-semibold text-amber-700 dark:text-amber-400">
                  Points d'attention
                </span>
              </div>
              <div className="text-[12.5px] leading-relaxed text-foreground prose prose-sm dark:prose-invert max-w-none [&_ul]:space-y-1 [&_li]:text-[12.5px]">
                <SourcedMarkdown text={sections.points || " "} sources={sources} caseId={caseId} />
              </div>
              {status === "loading" && (
                <span
                  className="ml-1 inline-block size-1.5 animate-pulse rounded-full bg-muted-foreground/40"
                  aria-hidden="true"
                />
              )}
            </div>
          </div>
        ) : (status === "loading" || status === "done") && content ? (
          /* Fallback: unsplit markdown */
          <div className="text-[13.5px] leading-relaxed text-foreground prose prose-sm dark:prose-invert max-w-none">
            <SourcedMarkdown text={content} sources={sources} caseId={caseId} />
            {status === "loading" && (
              <span
                className="ml-1 inline-block size-1.5 animate-pulse rounded-full bg-muted-foreground/40"
                aria-hidden="true"
              />
            )}
          </div>
        ) : null}

        {status === "done" && truncated && <TruncatedAnalysisNotice />}

        {status === "done" && saveFailed && (
          <div className="mt-3">
            <UnsavedNotice onRetry={retrySave} />
          </div>
        )}

        {status === "error" && (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <AlertCircle size={18} strokeWidth={1.5} className="text-amber-500" />
            <p className="text-[12.5px] text-muted-foreground">
              {messageUtilisateur(error, "Impossible de générer l'analyse pour le moment.")}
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
