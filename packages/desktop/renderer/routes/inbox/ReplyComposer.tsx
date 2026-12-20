import { useRef, useState } from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { draftReply, sendMail } from "@/lib/api/mail";
import { RecipientInput } from "./RecipientInput";
import { useMailContacts } from "@/hooks/useMailContacts";
import { messageUtilisateur } from "@/lib/api/user-message";

interface ReplyComposerProps {
  threadId: string;
  accountId: string;
  to: readonly string[];
  subject: string;
  inReplyToRemoteId?: string;
  onSent: () => void;
}

function parseCsv(value: string): string[] {
  return value
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/**
 * Réponse en ligne, en bas de la conversation. L'IA n'a pas de bouton dédié :
 * on tape `/ia [consigne]` dans le champ → Praxia rédige un brouillon éditable.
 * Cc / Cci optionnels via un bouton de bascule.
 */
export function ReplyComposer({ threadId, accountId, to, subject, inReplyToRemoteId, onSent }: ReplyComposerProps): JSX.Element {
  const [text, setText] = useState("");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [sending, setSending] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const contacts = useMailContacts();

  const isIaCommand = text.trimStart().toLowerCase().startsWith("/ia");
  const canSend = text.trim().length > 0 && to.length > 0 && !sending && !generating && !isIaCommand;

  async function generate(): Promise<void> {
    if (generating) return;
    const instruction = text.trimStart().slice(3).trim(); // ce qui suit "/ia"
    setGenerating(true);
    setError(null);
    try {
      const res = await draftReply(threadId, instruction.length > 0 ? instruction : undefined);
      setText(res.draft);
      taRef.current?.focus();
    } catch {
      setError("Praxia ne peut pas rédiger de réponse pour le moment : le modèle d'IA ne répond pas.");
    } finally {
      setGenerating(false);
    }
  }

  async function send(): Promise<void> {
    if (!canSend) return;
    const ccArr = parseCsv(cc);
    const bccArr = parseCsv(bcc);
    setSending(true);
    setError(null);
    try {
      await sendMail({
        account_id: accountId,
        to: [...to],
        subject,
        text,
        ...(ccArr.length > 0 ? { cc: ccArr } : {}),
        ...(bccArr.length > 0 ? { bcc: bccArr } : {}),
        ...(inReplyToRemoteId ? { inReplyToRemoteId } : {}),
      });
      setText("");
      setCc("");
      setBcc("");
      setShowCc(false);
      onSent();
    } catch (err) {
      setError(`Envoi impossible. ${messageUtilisateur(err)}`);
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void send();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && isIaCommand) {
      e.preventDefault();
      void generate();
    }
  }

  return (
    <div className="shrink-0 border-t border-border bg-card px-6 py-3">
      <div
        className={`rounded-lg border bg-background transition-colors focus-within:ring-2 focus-within:ring-ring ${
          isIaCommand ? "border-primary/50" : "border-border"
        }`}
      >
        {showCc && (
          <div className="space-y-1.5 border-b border-border px-3 py-2">
            <RecipientInput
              aria-label="Cc"
              value={cc}
              onChange={setCc}
              contacts={contacts}
              placeholder="Cc : copie@cabinet.fr, …"
              className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
            />
            <RecipientInput
              aria-label="Cci"
              value={bcc}
              onChange={setBcc}
              contacts={contacts}
              placeholder="Cci : copie-cachée@cabinet.fr, …"
              className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
            />
          </div>
        )}
        <textarea
          ref={taRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          aria-label="Répondre"
          placeholder="Répondre…   ·   tapez /ia pour une réponse rédigée par Praxia"
          className="w-full resize-none rounded-t-lg bg-transparent px-3 py-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowCc((v) => !v)}
              className={`text-[11.5px] ${showCc ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              Cc / Cci
            </button>
            <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              {generating ? (
                <>
                  <Loader2 className="size-3 animate-spin" strokeWidth={1.5} />
                  Praxia rédige…
                </>
              ) : isIaCommand ? (
                <>
                  <Sparkles className="size-3 text-primary" strokeWidth={1.5} />
                  Entrée pour générer une réponse IA
                </>
              ) : (
                "⌘ + Entrée pour envoyer"
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isIaCommand && (
              <Button type="button" size="sm" variant="outline" onClick={() => void generate()} disabled={generating}>
                {generating ? (
                  <Loader2 className="animate-spin" strokeWidth={1.5} />
                ) : (
                  <Sparkles strokeWidth={1.5} />
                )}
                Générer
              </Button>
            )}
            <Button type="button" size="sm" onClick={() => void send()} disabled={!canSend}>
              <Send strokeWidth={1.5} />
              {sending ? "Envoi…" : "Envoyer"}
            </Button>
          </div>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-[12px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
