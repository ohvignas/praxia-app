import { useEffect, useState } from "react";
import { Download, FolderPlus, Forward, ImageOff, Link2, Paperclip } from "lucide-react";
import type { MailAttachmentDto, MailMessageDto, MailThreadDto } from "@/lib/api/mail";
import * as mailApi from "@/lib/api/mail";
import { ReplyComposer } from "./ReplyComposer";
import { liensInertes, neutraliserLiensHtml } from "@/lib/liens-inertes";
import { formatBytes } from "../../../electron/format-units";

export interface CaseOption {
  id: string;
  reference: string;
  client_name: string;
}

interface ConversationProps {
  thread: MailThreadDto | null;
  messages: readonly MailMessageDto[];
  loading: boolean;
  error: Error | null;
  accountId: string | null;
  onReplySent: () => void;
  onForward?: () => void;
  cases?: readonly CaseOption[];
  onLink?: (caseId: string | null) => void;
}

function buildEmailSrcdoc(html: string, demandeImages: boolean): string {
  // Par défaut : images distantes bloquées (img-src data:). Si l'utilisateur les
  // affiche : on autorise https/http ET on restaure les src depuis data-blocked-src.
  // Banc procès : jamais d'image distante.
  const allowImages = demandeImages && !liensInertes();
  const csp = allowImages
    ? "default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline'; font-src data:"
    : "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
  const complet = allowImages
    ? html.replace(/data-blocked-src="([^"]*)"/g, (_m, enc: string) => `src="${decodeURIComponent(enc).replace(/"/g, "%22")}"`)
    : html;
  // Banc procès : liens du courriel en texte (adresse affichée), sans cible.
  const inertes = liensInertes();
  const body = inertes ? neutraliserLiensHtml(complet) : complet;
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    (inertes ? "</head>" : '<base target="_blank"></head>') +
    '<body style="margin:0;font:14px/1.6 -apple-system,system-ui,sans-serif;color:#18181b;word-wrap:break-word">' +
    body +
    "</body></html>"
  );
}

// L'email contient-il des visuels distants bloqués ? (img neutralisées en
// data-blocked-src OU backgrounds CSS en url(http…), bloqués par la CSP).
function hasRemoteVisuals(html: string): boolean {
  return /data-blocked-src/i.test(html) || /url\(\s*["']?https?:\/\//i.test(html);
}

function formatMessageDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function Conversation(props: ConversationProps): JSX.Element {
  const { thread, messages, loading, error, accountId, onReplySent, onForward, cases, onLink } = props;
  const [showImages, setShowImages] = useState(false);
  // Statut de versement au dossier, par id de pièce jointe.
  const [attachStatus, setAttachStatus] = useState<Record<string, "pending" | "done" | "error">>({});
  // Re-bloquer les images et oublier les statuts quand on change de conversation.
  useEffect(() => {
    setShowImages(false);
    setAttachStatus({});
  }, [thread?.id]);

  const onAttachToCase = (att: MailAttachmentDto, caseId: string): void => {
    if (caseId === "") return;
    setAttachStatus((s) => ({ ...s, [att.id]: "pending" }));
    mailApi
      .attachToCase(att.id, caseId)
      .then(() => setAttachStatus((s) => ({ ...s, [att.id]: "done" })))
      .catch(() => setAttachStatus((s) => ({ ...s, [att.id]: "error" })));
  };

  if (thread === null) {
    return (
      <section className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Sélectionnez une conversation
      </section>
    );
  }

  if (loading) {
    return (
      <section className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Chargement…
      </section>
    );
  }

  if (error) {
    return (
      <section className="flex flex-1 items-center justify-center text-sm text-destructive">
        Conversation injoignable.
      </section>
    );
  }

  const participants = Array.from(new Set(messages.map((m) => m.from_addr))).join(", ");
  const lastIndex = messages.length - 1;
  const linked = thread.case_id !== null;
  const replyTo = messages[0]?.from_addr;
  const inReplyToRemoteId = messages[lastIndex]?.remote_id;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-border px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold leading-tight text-foreground">
              {thread.subject}
            </h2>
            <p className="mt-1.5 truncate text-sm text-muted-foreground">
              {messages.length} message{messages.length > 1 ? "s" : ""}
              {participants && <span> · {participants}</span>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onForward && (
              <button
                type="button"
                onClick={onForward}
                className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px] font-medium text-foreground hover:bg-muted"
              >
                <Forward className="size-3.5 shrink-0" strokeWidth={1.5} />
                Transférer
              </button>
            )}
            {cases && onLink && (
            <label
              className={`flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-1.5 text-[13px] ${
                linked
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
                  : "border-border bg-card text-muted-foreground"
              }`}
            >
              <Link2 className="size-4 shrink-0" strokeWidth={1.5} />
              <span className="shrink-0">Affaire liée</span>
              <select
                aria-label="Lier à l'affaire"
                value={thread.case_id ?? ""}
                onChange={(e) => onLink(e.target.value === "" ? null : e.target.value)}
                className="max-w-[200px] truncate bg-transparent text-foreground outline-none"
              >
                <option value="">Aucun</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.reference} · {c.client_name}
                  </option>
                ))}
              </select>
            </label>
            )}
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
        <div className="space-y-3">
          {messages.map((m, i) => {
            const expanded = i === lastIndex;
            if (!expanded) {
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-[13px]"
                >
                  <span className="truncate font-medium text-foreground">
                    {m.from_name ?? m.from_addr}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatMessageDate(m.date)}
                  </span>
                </div>
              );
            }
            return (
              <div key={m.id} className="flex flex-col rounded-lg border border-border bg-card">
                <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-foreground">
                      {m.from_name ?? m.from_addr}
                    </div>
                    <div className="text-[12px] text-muted-foreground">{m.from_addr}</div>
                  </div>
                  <span className="shrink-0 text-[11.5px] text-muted-foreground">
                    {formatMessageDate(m.date)}
                  </span>
                </header>
                <div className="px-5 py-5">
                  {m.body_html ? (
                    <>
                      {!liensInertes() && !showImages && hasRemoteVisuals(m.body_html) && (
                        <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-[12.5px] text-muted-foreground">
                          <span className="flex items-center gap-1.5">
                            <ImageOff className="size-3.5 shrink-0" strokeWidth={1.5} />
                            Images distantes bloquées (protection de la vie privée).
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowImages(true)}
                            className="shrink-0 font-medium text-foreground hover:underline"
                          >
                            Afficher les images
                          </button>
                        </div>
                      )}
                      <iframe
                        title="Corps de l'email"
                        sandbox=""
                        srcDoc={buildEmailSrcdoc(m.body_html, showImages)}
                        className="w-full rounded-md bg-white"
                        style={{ minHeight: "min(60vh, 560px)", border: 0 }}
                      />
                    </>
                  ) : (
                    <pre className="whitespace-pre-wrap font-sans text-[14px] leading-relaxed text-foreground">
                      {m.body_text ?? ""}
                    </pre>
                  )}
                  {m.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.attachments.map((att) => {
                        const status = attachStatus[att.id];
                        return (
                          <div
                            key={att.id}
                            className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-[12px]"
                          >
                            <Paperclip className="size-[13px] shrink-0 text-muted-foreground" strokeWidth={1.5} />
                            <span className="max-w-[180px] truncate font-medium text-foreground">{att.filename}</span>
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
                                <span className="shrink-0 text-muted-foreground">Versée à l'affaire ✓</span>
                              ) : (
                                <span className="flex shrink-0 items-center gap-1">
                                  <FolderPlus className="size-[13px] shrink-0 text-muted-foreground" strokeWidth={1.5} />
                                  <select
                                    aria-label={`Ajouter ${att.filename} à une affaire`}
                                    value=""
                                    onChange={(e) => onAttachToCase(att, e.target.value)}
                                    className="max-w-[160px] truncate bg-transparent text-foreground outline-none"
                                  >
                                    <option value="">Ajouter à l'affaire…</option>
                                    {cases.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.reference} · {c.client_name}
                                      </option>
                                    ))}
                                  </select>
                                  {status === "error" && (
                                    <span className="shrink-0 text-destructive">Échec du versement</span>
                                  )}
                                </span>
                              )
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {accountId && replyTo ? (
        <ReplyComposer
          threadId={thread.id}
          accountId={accountId}
          to={[replyTo]}
          subject={thread.subject.startsWith("RE:") ? thread.subject : `RE: ${thread.subject}`}
          {...(inReplyToRemoteId ? { inReplyToRemoteId } : {})}
          onSent={onReplySent}
        />
      ) : null}
    </section>
  );
}
