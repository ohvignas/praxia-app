import { useState } from "react";
import { ChevronDown, ChevronUp, Download, FolderPlus, Paperclip } from "lucide-react";
import type { MailAttachmentDto } from "@/lib/api/mail";
import * as mailApi from "@/lib/api/mail";
import type { CaseOption } from "./Conversation";
import { formatBytes } from "../../../electron/format-units";

/** Images inline (cid:) déjà rendues dans le corps — pas listées comme PJ. */
function isInlineImage(att: MailAttachmentDto): boolean {
  return att.content_id !== null && att.mime.startsWith("image/");
}

interface MessageAttachmentsProps {
  attachments: readonly MailAttachmentDto[];
  attachStatus: Record<string, "pending" | "done" | "error">;
  onAttachToCase: (att: MailAttachmentDto, caseId: string) => void;
  cases?: readonly CaseOption[] | undefined;
}

export function MessageAttachments({
  attachments,
  attachStatus,
  onAttachToCase,
  cases,
}: MessageAttachmentsProps): JSX.Element | null {
  const downloadable = attachments.filter((a) => !isInlineImage(a));
  const [expanded, setExpanded] = useState(downloadable.length <= 1);

  if (downloadable.length === 0) return null;

  const totalSize = downloadable.reduce((sum, a) => sum + a.size, 0);
  const summary =
    downloadable.length === 1
      ? "1 pièce jointe"
      : `${downloadable.length} pièces jointes`;

  return (
    <div className="mt-3 shrink-0 border-t border-border pt-3">
      {downloadable.length > 1 ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-left text-[12.5px] text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          aria-expanded={expanded}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Paperclip className="size-3.5 shrink-0" strokeWidth={1.5} />
            <span className="truncate font-medium">
              {summary}
              <span className="font-normal text-muted-foreground"> · {formatBytes(totalSize)}</span>
            </span>
          </span>
          {expanded ? (
            <ChevronUp className="size-4 shrink-0" strokeWidth={1.5} />
          ) : (
            <ChevronDown className="size-4 shrink-0" strokeWidth={1.5} />
          )}
        </button>
      ) : (
        <div className="flex items-center gap-2 px-1 py-1.5 text-[12.5px] text-muted-foreground">
          <Paperclip className="size-3.5 shrink-0" strokeWidth={1.5} />
          <span className="font-medium">{summary}</span>
        </div>
      )}

      {expanded ? (
        <div className="mt-1 max-h-36 space-y-1 overflow-y-auto pr-1">
          {downloadable.map((att) => (
            <AttachmentRow
              key={att.id}
              att={att}
              status={attachStatus[att.id]}
              cases={cases}
              onAttachToCase={onAttachToCase}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function AttachmentRow({
  att,
  status,
  cases,
  onAttachToCase,
}: {
  att: MailAttachmentDto;
  status?: "pending" | "done" | "error" | undefined;
  cases?: readonly CaseOption[] | undefined;
  onAttachToCase: (att: MailAttachmentDto, caseId: string) => void;
}): JSX.Element {
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-[12px]">
      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{att.filename}</span>
      <span className="shrink-0 text-muted-foreground">{formatBytes(att.size)}</span>
      <button
        type="button"
        aria-label={`Télécharger ${att.filename}`}
        onClick={() => void mailApi.downloadAttachment(att)}
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Download className="size-[13px]" strokeWidth={1.5} />
      </button>
      {cases && cases.length > 0 && (
        status === "pending" ? (
          <span className="shrink-0 text-muted-foreground">Versement…</span>
        ) : status === "done" ? (
          <span className="shrink-0 text-muted-foreground">Versée ✓</span>
        ) : (
          <span className="flex shrink-0 items-center gap-1">
            <FolderPlus className="size-[13px] shrink-0 text-muted-foreground" strokeWidth={1.5} />
            <select
              aria-label={`Ajouter ${att.filename} à une affaire`}
              value=""
              onChange={(e) => onAttachToCase(att, e.target.value)}
              className="max-w-[140px] truncate bg-transparent text-foreground outline-none"
            >
              <option value="">À l'affaire…</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.reference} · {c.client_name}
                </option>
              ))}
            </select>
            {status === "error" && (
              <span className="shrink-0 text-destructive">Échec</span>
            )}
          </span>
        )
      )}
    </div>
  );
}
