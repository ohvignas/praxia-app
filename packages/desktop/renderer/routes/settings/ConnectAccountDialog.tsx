import { useEffect, useState } from "react";
import { ChevronDown, Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { connectImap, connectMicrosoft, connectGmail, getMicrosoftOAuthConfigured, startMicrosoftOAuth, getGoogleOAuthConfigured, startGoogleOAuth } from "@/lib/api/mail";
import { messageUtilisateur } from "@/lib/api/user-message";

interface PraxiaOAuthBridge {
  oauthMicrosoftConfigured?: () => Promise<boolean>;
  oauthMicrosoft?: () => Promise<{
    email: string;
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
  }>;
  oauthGoogleConfigured?: () => Promise<boolean>;
  oauthGoogle?: () => Promise<{
    email: string;
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
  }>;
  oauthCancel?: () => Promise<void>;
}

function oauthBridge(): PraxiaOAuthBridge | undefined {
  return (window as unknown as { praxia?: PraxiaOAuthBridge }).praxia;
}


/** La fenêtre de connexion fermée par l'avocat : pas une erreur à afficher. */
function estAnnulation(err: unknown): boolean {
  return err instanceof Error && /annulé/.test(err.message);
}

export interface ConnectAccountDialogProps {
  open: boolean;
  onClose: () => void;
  /** Called with the new account id after a successful IMAP connection. */
  onConnected: (accountId: string) => void;
}

export function ConnectAccountDialog({ open, onClose, onConnected }: ConnectAccountDialogProps) {
  const [email, setEmail] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(993);
  const [secure, setSecure] = useState(true);
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState(465);
  const [submitting, setSubmitting] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msEnabled, setMsEnabled] = useState(false);
  const [gmailEnabled, setGmailEnabled] = useState(false);
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const b = oauthBridge();
    if (b?.oauthMicrosoftConfigured) {
      // Electron : pont IPC.
      b.oauthMicrosoftConfigured()
        .then((ok) => {
          if (!cancelled) setMsEnabled(ok);
        })
        .catch(() => {
          if (!cancelled) setMsEnabled(false);
        });
    } else {
      // Navigateur : flux web backend (le backend a-t-il un PRAXIA_MS_CLIENT_ID ?).
      getMicrosoftOAuthConfigured()
        .then((r) => {
          if (!cancelled) setMsEnabled(r.configured);
        })
        .catch(() => {
          if (!cancelled) setMsEnabled(false);
        });
    }
    if (b?.oauthGoogleConfigured) {
      // Electron : pont IPC.
      b.oauthGoogleConfigured()
        .then((ok) => {
          if (!cancelled) setGmailEnabled(ok);
        })
        .catch(() => {
          if (!cancelled) setGmailEnabled(false);
        });
    } else {
      // Navigateur : flux web backend (PRAXIA_GOOGLE_CLIENT_ID + _SECRET présents ?).
      getGoogleOAuthConfigured()
        .then((r) => {
          if (!cancelled) setGmailEnabled(r.configured);
        })
        .catch(() => {
          if (!cancelled) setGmailEnabled(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  if (!open) return null;

  const canSubmit = !!email && !!host && !!pass && !!smtpHost && !submitting;

  async function handleMicrosoft() {
    const b = oauthBridge();
    setSubmitting(true);
    setOauthBusy(true);
    setError(null);
    try {
      if (b?.oauthMicrosoft) {
        // Electron : le pont IPC ouvre le navigateur système et renvoie les tokens.
        const tokens = await b.oauthMicrosoft();
        const acc = await connectMicrosoft({
          email: tokens.email,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
        });
        setOauthBusy(false);
        onConnected(acc.id);
        onClose();
        return;
      }
      // Navigateur : le backend orchestre le PKCE ; on redirige vers Microsoft.
      // Au retour, le callback backend crée le compte et renvoie sur /settings/connected.
      const { url } = await startMicrosoftOAuth();
      window.location.assign(url);
    } catch (err) {
      setOauthBusy(false);
      if (estAnnulation(err)) {
        setSubmitting(false);
        return;
      }
      setError(messageUtilisateur(err, "Connexion Microsoft impossible. Réessayez."));
      setSubmitting(false);
    }
  }

  async function handleGoogle() {
    const b = oauthBridge();
    setSubmitting(true);
    setOauthBusy(true);
    setError(null);
    try {
      if (b?.oauthGoogle) {
        // Electron : pont IPC.
        const tokens = await b.oauthGoogle();
        const acc = await connectGmail({
          email: tokens.email,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
        });
        setOauthBusy(false);
        onConnected(acc.id);
        onClose();
        return;
      }
      // Navigateur : le backend orchestre le PKCE ; on redirige vers Google.
      const { url } = await startGoogleOAuth();
      window.location.assign(url);
    } catch (err) {
      setOauthBusy(false);
      if (estAnnulation(err)) {
        setSubmitting(false);
        return;
      }
      setError(messageUtilisateur(err, "Connexion Gmail impossible. Réessayez."));
      setSubmitting(false);
    }
  }

  function close() {
    if (oauthBusy) {
      void oauthBridge()?.oauthCancel?.();
      setOauthBusy(false);
      setSubmitting(false);
      onClose();
      return;
    }
    if (submitting) return;
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const acc = await connectImap({
        email,
        display_name: null,
        host,
        port,
        secure,
        user: user || email,
        pass,
        smtpHost,
        smtpPort,
      });
      onConnected(acc.id);
      onClose();
    } catch (err) {
      setError(messageUtilisateur(err, "Connexion impossible. Réessayez."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connecter un compte email"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-6 pt-[12vh]"
      onClick={close}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-[480px] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 className="text-[14px] font-medium text-foreground">Connecter un compte email</h2>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              Connectez une boîte email via IMAP/SMTP.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fermer"
            onClick={close}
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted"
          >
            <X size={15} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          <div className="space-y-2">
            <p className="text-[12px] font-medium text-foreground">Connexion rapide</p>
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start gap-2"
              disabled={!msEnabled || submitting}
              onClick={handleMicrosoft}
            >
              <Mail size={15} strokeWidth={1.5} />
              Connecter Microsoft 365
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start gap-2"
              disabled={!gmailEnabled || submitting}
              onClick={handleGoogle}
            >
              <Mail size={15} strokeWidth={1.5} />
              Connecter Gmail
            </Button>
            {!msEnabled && !gmailEnabled && (
              <p className="text-[12px] text-muted-foreground">
                Connexion OAuth non configurée. Utilisez l&apos;IMAP ci-dessous pour l&apos;instant.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            aria-expanded={showManual}
            className="flex w-full items-center gap-3 text-[11.5px] text-muted-foreground hover:text-foreground"
          >
            <span className="h-px flex-1 bg-border" />
            <span className="flex items-center gap-1">
              connexion manuelle (IMAP)
              <ChevronDown
                size={13}
                strokeWidth={1.5}
                className={showManual ? "rotate-180 transition-transform" : "transition-transform"}
              />
            </span>
            <span className="h-px flex-1 bg-border" />
          </button>

          {showManual && (
            <>
          <div className="space-y-1.5">
            <Label htmlFor="mail-email">Adresse email</Label>
            <Input
              id="mail-email"
              type="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="vous@cabinet.fr"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="mail-host">Serveur IMAP</Label>
              <Input
                id="mail-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="imap.cabinet.fr"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mail-port">Port IMAP</Label>
              <Input
                id="mail-port"
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <input
              type="checkbox"
              checked={secure}
              onChange={(e) => setSecure(e.target.checked)}
              className="size-3.5 rounded border-input"
            />
            Connexion sécurisée (TLS)
          </label>

          <div className="space-y-1.5">
            <Label htmlFor="mail-user">Identifiant (optionnel)</Label>
            <Input
              id="mail-user"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="Par défaut : adresse email"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mail-pass">Mot de passe</Label>
            <Input
              id="mail-pass"
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="mail-smtp">Serveur SMTP</Label>
              <Input
                id="mail-smtp"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.cabinet.fr"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mail-smtp-port">Port SMTP</Label>
              <Input
                id="mail-smtp-port"
                type="number"
                value={smtpPort}
                onChange={(e) => setSmtpPort(Number(e.target.value))}
              />
            </div>
          </div>

          <p className="text-[12px] text-muted-foreground">
            Pour Gmail ou Outlook, utilisez un mot de passe d&apos;application.
          </p>
            </>
          )}

          {error && (
            <p role="alert" className="text-[12.5px] text-destructive">
              {error}
            </p>
          )}

          <div className="flex shrink-0 justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={close} disabled={submitting && !oauthBusy}>
              {oauthBusy ? "Annuler" : showManual ? "Annuler" : "Fermer"}
            </Button>
            {showManual && (
              <Button type="submit" disabled={!canSubmit}>
                {submitting ? "Connexion…" : "Connecter"}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
