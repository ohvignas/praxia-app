import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendMail } from "@/lib/api/mail";
import { RecipientInput } from "./RecipientInput";
import { useMailContacts } from "@/hooks/useMailContacts";
import { messageUtilisateur } from "@/lib/api/user-message";

interface ComposeInitial {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  inReplyToRemoteId?: string;
}

interface ComposeSheetProps {
  open: boolean;
  accountId: string;
  initial: ComposeInitial;
  onClose: () => void;
  onSent: () => void;
}

function parseCsv(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function ComposeSheet(props: ComposeSheetProps): JSX.Element | null {
  const { open, accountId, initial, onClose, onSent } = props;

  const [to, setTo] = useState(initial.to.join(", "));
  const [cc, setCc] = useState((initial.cc ?? []).join(", "));
  const [bcc, setBcc] = useState((initial.bcc ?? []).join(", "));
  const [subject, setSubject] = useState(initial.subject);
  const [text, setText] = useState(initial.text ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contacts = useMailContacts();

  if (!open) return null;

  const parsedTo = parseCsv(to);
  const parsedCc = parseCsv(cc);
  const parsedBcc = parseCsv(bcc);
  const canSend = parsedTo.length > 0 && subject.trim().length > 0 && !sending;

  async function handleSend() {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      await sendMail({
        account_id: accountId,
        to: parsedTo,
        ...(parsedCc.length ? { cc: parsedCc } : {}),
        ...(parsedBcc.length ? { bcc: parsedBcc } : {}),
        subject,
        text,
        ...(initial.inReplyToRemoteId ? { inReplyToRemoteId: initial.inReplyToRemoteId } : {}),
      });
      onSent();
      onClose();
    } catch (err) {
      setError(messageUtilisateur(err, "Envoi impossible. Réessayez."));
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Rédaction d'un email"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[480px] flex-col border-l border-border bg-card shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <h2 className="text-[14px] font-medium text-foreground">Nouveau message</h2>
        <button
          type="button"
          aria-label="Fermer"
          onClick={onClose}
          className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted"
        >
          <X size={15} strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <div className="space-y-1.5">
          <Label htmlFor="compose-to">Destinataires</Label>
          <RecipientInput
            id="compose-to"
            aria-label="Destinataires"
            value={to}
            onChange={setTo}
            contacts={contacts}
            placeholder="destinataire@cabinet.fr"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="compose-cc">Cc</Label>
          <RecipientInput
            id="compose-cc"
            aria-label="Cc"
            value={cc}
            onChange={setCc}
            contacts={contacts}
            placeholder="copie@cabinet.fr"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="compose-bcc">Cci</Label>
          <RecipientInput
            id="compose-bcc"
            aria-label="Cci"
            value={bcc}
            onChange={setBcc}
            contacts={contacts}
            placeholder="copie-cachée@cabinet.fr"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="compose-subject">Objet</Label>
          <Input
            id="compose-subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="compose-text">Message</Label>
          <textarea
            id="compose-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={10}
            className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>

        {error && (
          <p role="alert" className="text-[12.5px] text-destructive">
            {error}
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3.5">
        {sending && <span className="mr-auto text-[12.5px] text-muted-foreground">Envoi…</span>}
        <Button type="button" variant="outline" onClick={onClose} disabled={sending}>
          Annuler
        </Button>
        <Button type="button" onClick={handleSend} disabled={!canSend}>
          Envoyer
        </Button>
      </div>
    </div>
  );
}
