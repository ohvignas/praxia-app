import { StatusBadge } from "@/components/common/StatusBadge";
import type { ReleaseNoteHighlight, ReleaseNotes } from "../../praxia-bridge.d";

/**
 * Corps du changelog : un résumé par source (compteurs) puis, par source, le
 * détail repliable groupé par code/article et par décision. Purement présentatif.
 */
export function LibraryChangelog({ notes }: { notes: ReleaseNotes | null }) {
  if (!notes || notes.sources.length === 0) {
    return <p className="text-[13px] text-muted-foreground">Détail des nouveautés indisponible.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {notes.sources.map((source) => {
        const codes = source.highlights.filter((h) => h.kind === "code");
        const decisions = source.highlights.filter((h) => h.kind === "case_law");
        return (
          <div key={source.sourceId} className="rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-foreground">{source.label}</span>
              {source.added > 0 && <StatusBadge tone="success">+{source.added} ajouts</StatusBadge>}
              {source.updated > 0 && <StatusBadge tone="info">{source.updated} mises à jour</StatusBadge>}
              {source.removed > 0 && <StatusBadge tone="muted">−{source.removed} retraits</StatusBadge>}
            </div>

            {codes.length > 0 && (
              <Group title="Codes & articles" highlights={codes} />
            )}
            {decisions.length > 0 && (
              <Group title="Décisions" highlights={decisions} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Group({ title, highlights }: { title: string; highlights: ReleaseNoteHighlight[] }) {
  return (
    <details className="mt-2 group">
      <summary className="cursor-pointer list-none text-[12.5px] font-medium text-muted-foreground hover:text-foreground">
        {title}
      </summary>
      <ul className="mt-1.5 flex flex-col gap-1">
        {highlights.map((group) => (
          <li key={group.label} className="text-[12.5px] text-muted-foreground">
            <span className="font-medium text-foreground">{group.label}</span>
            {group.items.length > 0 && (
              <span> : {group.items.join(", ")}{group.overflow > 0 ? `, +${group.overflow} autres` : ""}</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
