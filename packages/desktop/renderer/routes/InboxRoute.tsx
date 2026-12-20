import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MailPlus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMailAccounts } from "@/hooks/useMailAccounts";
import { useMailFolders } from "@/hooks/useMailFolders";
import { useMailThreads } from "@/hooks/useMailThreads";
import { useMailThread } from "@/hooks/useMailThread";
import { useMailSearch } from "@/hooks/useMailSearch";
import { useCases } from "@/hooks/useCases";
import { linkThreadToCase, syncAccount } from "@/lib/api/mail";
import { onMailChanged } from "@/lib/mail/mail-events";
import { MailSidebar } from "./inbox/MailSidebar";
import { ThreadList } from "./inbox/ThreadList";
import { Conversation } from "./inbox/Conversation";
import { ComposeSheet } from "./inbox/ComposeSheet";

export function InboxRoute(): JSX.Element {
  // All hooks are called unconditionally (Rules of Hooks). Early-return JSX comes after.
  const accounts = useMailAccounts();
  const [accountId, setAccountId] = useState<string | null>(null);
  useEffect(() => {
    if (accountId === null && accounts.data.length > 0) {
      setAccountId(accounts.data[0]?.id ?? null);
    }
  }, [accounts.data, accountId]);

  const folders = useMailFolders(accountId);
  const [folderId, setFolderId] = useState<string | null>(null);
  useEffect(() => {
    if (folders.data.length === 0) return;
    // Sélection par défaut ET re-sélection après changement de compte : tant que
    // les dossiers du nouveau compte n'étaient pas chargés, folderId pouvait
    // pointer un dossier de l'ancien compte (liste affichée vide). On ne garde
    // folderId que s'il appartient à la liste courante, sinon → inbox.
    if (folderId !== null && folders.data.some((f) => f.id === folderId)) return;
    // Boîte de réception par défaut, même vide (comportement attendu d'un client email).
    const inbox = folders.data.find((f) => f.role === "inbox") ?? folders.data[0];
    setFolderId(inbox ? inbox.id : null);
  }, [folders.data, folderId]);

  // Changer de compte : recharge ses dossiers et repart sur son inbox.
  const onSelectAccount = (id: string) => {
    if (id === accountId) return;
    setAccountId(id);
    setFolderId(null);
    setThreadId(null);
  };

  const threads = useMailThreads(accountId, folderId);

  // Recherche : tant que searchQ est vide, results === null → liste du dossier.
  const [searchQ, setSearchQ] = useState("");
  const [searchUnread, setSearchUnread] = useState(false);
  const [searchAllAccounts, setSearchAllAccounts] = useState(false);
  const search = useMailSearch({
    q: searchQ,
    ...(searchAllAccounts ? {} : accountId ? { accountId } : {}),
    ...(searchUnread ? { unread: true } : {}),
  });
  // « Non lus » s'applique aussi à la liste du dossier (hors recherche) ; en
  // recherche le serveur filtre déjà unread=1, le re-filtre client est sans effet.
  const baseThreads = search.results ?? threads.data;
  const visibleThreads = searchUnread ? baseThreads.filter((t) => t.unread) : baseThreads;

  const [threadId, setThreadId] = useState<string | null>(null);
  // Ouvre automatiquement la conversation la plus récente de la liste affichée
  // (résultats de recherche si recherche active, sinon dossier) — pas de clic
  // requis, y compris après un changement de compte ou de dossier (threadId
  // orphelin → on retombe sur le premier de la liste courante).
  useEffect(() => {
    if (visibleThreads.length === 0) return;
    if (threadId !== null && visibleThreads.some((t) => t.id === threadId)) return;
    setThreadId(visibleThreads[0]?.id ?? null);
  }, [visibleThreads, threadId]);
  const thread = useMailThread(threadId);

  const cases = useCases();
  const caseOptions = cases.data.map((c) => ({ id: c.id, reference: c.ref, client_name: c.client }));

  const [composeOpen, setComposeOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  useEffect(() => onMailChanged(() => setLastSync(new Date())), []);

  const doSync = async () => {
    if (!accountId) return;
    setSyncing(true);
    try {
      await syncAccount(accountId);
    } finally {
      setSyncing(false);
    }
    folders.reload();
    threads.reload();
  };

  const onLink = async (caseId: string | null) => {
    const t = thread.data?.thread;
    if (!t) return;
    await linkThreadToCase(t.id, caseId);
    thread.reload();
    threads.reload();
  };

  // ComposeSheet sert au « Nouveau message » ET au transfert (pré-rempli).
  const [composeInitial, setComposeInitial] = useState<{ to: string[]; subject: string; text?: string }>({
    to: [],
    subject: "",
  });
  const openNewMessage = () => {
    setComposeInitial({ to: [], subject: "" });
    setComposeOpen(true);
  };
  const onForward = () => {
    const t = thread.data?.thread;
    if (!t) return;
    const msgs = thread.data?.messages ?? [];
    const last = msgs[msgs.length - 1];
    const sender = last?.from_name ? `${last.from_name} <${last.from_addr}>` : (last?.from_addr ?? "");
    const quoted = `\n\n---------- Message transféré ----------\nDe : ${sender}\nObjet : ${t.subject}\n\n${last?.body_text ?? "(corps non disponible en texte)"}`;
    setComposeInitial({
      to: [],
      subject: t.subject.startsWith("TR:") ? t.subject : `TR: ${t.subject}`,
      text: quoted,
    });
    setComposeOpen(true);
  };

  if (accounts.loading) {
    return <div className="p-6 text-sm text-muted-foreground">Chargement…</div>;
  }

  if (accounts.data.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="sr-only">Messages</h1>
        <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center">
          <MailPlus className="mx-auto size-10 text-muted-foreground" strokeWidth={1.5} />
          <h2 className="mt-4 text-base font-semibold text-foreground">
            Connectez votre boîte mail
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
            Reliez votre boîte mail (Gmail, Outlook ou celle de votre fournisseur) pour lire et envoyer vos emails depuis Praxia.
          </p>
          <Link
            to="/settings/connected"
            className="mt-6 inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Connecter un compte
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <h1 className="sr-only">Messages</h1>
      <MailSidebar
        folders={folders.data}
        activeFolderId={folderId}
        onSelectFolder={setFolderId}
        accounts={accounts.data}
        activeAccountId={accountId}
        onSelectAccount={onSelectAccount}
        onCompose={openNewMessage}
      />

      <section className="flex w-[380px] shrink-0 flex-col border-r border-border min-h-0">
        <div className="flex h-12 items-center justify-between border-b border-border px-3">
          <Button size="sm" variant="ghost" onClick={doSync} disabled={syncing}>
            <RefreshCw strokeWidth={1.5} />
            Actualiser
          </Button>
          {lastSync ? (
            <span className="text-xs text-muted-foreground">
              {`Synchronisé à ${lastSync.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}
            </span>
          ) : null}
        </div>
        <div className="flex-1 overflow-auto">
          <ThreadList
            threads={visibleThreads}
            loading={threads.loading}
            error={threads.error}
            selectedId={threadId}
            onSelect={setThreadId}
            searchQ={searchQ}
            onSearchQChange={setSearchQ}
            searchUnread={searchUnread}
            onToggleUnread={() => setSearchUnread((v) => !v)}
            searchAllAccounts={searchAllAccounts}
            onToggleAllAccounts={() => setSearchAllAccounts((v) => !v)}
            searching={search.searching}
          />
        </div>
      </section>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Conversation
          thread={thread.data?.thread ?? null}
          messages={thread.data?.messages ?? []}
          loading={thread.loading}
          error={thread.error}
          accountId={accountId}
          onReplySent={() => {
            threads.reload();
            thread.reload();
          }}
          onForward={onForward}
          cases={caseOptions}
          onLink={onLink}
        />
      </section>

      {accountId && composeOpen ? (
        <ComposeSheet
          open
          accountId={accountId}
          initial={composeInitial}
          onClose={() => setComposeOpen(false)}
          onSent={() => {
            setComposeOpen(false);
            threads.reload();
          }}
        />
      ) : null}
    </div>
  );
}
