import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Mail, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMailAccounts } from "@/hooks/useMailAccounts";
import { disconnectAccount } from "@/lib/api/mail";
import { ConnectAccountDialog } from "./ConnectAccountDialog";
import { PraxiaLinkSection } from "./PraxiaLinkSection";
import { messageUtilisateur } from "@/lib/api/user-message";

const PROVIDER_LABEL: Record<string, string> = {
  imap: "Autre fournisseur",
  microsoft: "Microsoft 365",
  gmail: "Gmail",
};

const OAUTH_ERROR_LABEL: Record<string, string> = {
  missing_code: "réponse Microsoft incomplète",
  store_unavailable: "base chiffrée non montée",
  verify_failed: "le compte n'a pas pu être vérifié",
  exchange_failed: "échec de l'échange du code (lien expiré ou refusé)",
};


export function ConnectedSection() {
  const { data, loading, error, reload } = useMailAccounts();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  // Retour du flux OAuth web (le callback backend redirige ici avec un paramètre).
  useEffect(() => {
    const connected = searchParams.get("mail_connected");
    const errCode = searchParams.get("mail_error");
    if (connected) {
      const label = connected === "gmail" ? "Gmail" : "Microsoft 365";
      setNotice({ type: "ok", text: `Compte ${label} connecté.` });
      reload();
      searchParams.delete("mail_connected");
      setSearchParams(searchParams, { replace: true });
    } else if (errCode) {
      setNotice({
        type: "error",
        text: `Connexion Microsoft échouée : ${OAUTH_ERROR_LABEL[errCode] ?? errCode}.`,
      });
      searchParams.delete("mail_error");
      setSearchParams(searchParams, { replace: true });
    }
    // Exécuté une seule fois au montage (au retour de Microsoft).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDisconnect = async (id: string) => {
    await disconnectAccount(id);
    reload();
  };

  return (
    <div className="space-y-10">
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-medium text-foreground">Comptes connectés</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">
              Les boîtes email reliées à Praxia pour consulter et envoyer vos messages.
            </p>
          </div>
          {data.length > 0 && (
            <Button type="button" size="sm" onClick={() => setDialogOpen(true)}>
              <Plus strokeWidth={1.5} />
              Connecter un compte
            </Button>
          )}
        </div>

        {notice && (
          <p
            role="status"
            className={`rounded-lg border px-4 py-2.5 text-[12.5px] ${
              notice.type === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "border-destructive/30 bg-destructive/10 text-destructive"
            }`}
          >
            {notice.text}
          </p>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Chargement…</p>
        ) : error ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-destructive">Les comptes n'ont pas pu être chargés. {messageUtilisateur(error)}</p>
            <Button type="button" size="sm" variant="outline" onClick={reload}>
              Réessayer
            </Button>
          </div>
        ) : data.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border py-14 text-center">
            <div className="rounded-full bg-primary/10 p-3">
              <Mail className="size-7" strokeWidth={1.5} />
            </div>
            <div className="max-w-md space-y-1">
              <h3 className="text-sm font-medium text-foreground">Aucun compte connecté</h3>
              <p className="text-[12.5px] text-muted-foreground">
                Connectez une boîte email (Gmail, Outlook ou autre) pour commencer.
              </p>
            </div>
            <Button type="button" size="sm" onClick={() => setDialogOpen(true)}>
              <Plus strokeWidth={1.5} />
              Connecter un compte
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {data.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-4 rounded-lg border border-border bg-card px-4 py-3"
              >
                <span
                  className={`size-1.5 rounded-full shrink-0 ${
                    a.status === "needs_reauth" ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                  aria-hidden
                />
                <div className="flex-1 min-w-0">
                  <span className="block truncate text-[13.5px] font-medium text-foreground">
                    {a.email}
                  </span>
                  <p className="text-[11.5px] text-muted-foreground">
                    {PROVIDER_LABEL[a.provider] ?? a.provider}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => void handleDisconnect(a.id)}
                >
                  Déconnecter
                </Button>
              </div>
            ))}
          </div>
        )}

        <ConnectAccountDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onConnected={() => {
            setDialogOpen(false);
            reload();
          }}
        />
      </div>

      <PraxiaLinkSection />

    </div>
  );
}
