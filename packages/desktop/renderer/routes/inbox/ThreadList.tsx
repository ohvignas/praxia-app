import { Paperclip, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { Skeleton } from "@/components/common/Skeleton";
import type { MailThreadDto } from "@/lib/api/mail";

interface ThreadListProps {
  threads: readonly MailThreadDto[];
  loading: boolean;
  error: Error | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  searchQ: string;
  onSearchQChange: (q: string) => void;
  searchUnread: boolean;
  onToggleUnread: () => void;
  searchAllAccounts: boolean;
  onToggleAllAccounts: () => void;
  searching: boolean;
}

// Chip de filtre toggle (même style que les boutons de MailSidebar).
function FilterChip(props: { label: string; active: boolean; onToggle: () => void }): JSX.Element {
  return (
    <button
      type="button"
      onClick={props.onToggle}
      aria-pressed={props.active}
      className={cn(
        "inline-flex h-6 items-center rounded-md px-2 text-xs",
        props.active
          ? "bg-muted font-medium text-foreground"
          : "text-muted-foreground hover:bg-muted/50",
      )}
    >
      {props.label}
    </button>
  );
}

function formatThreadDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export function ThreadList(props: ThreadListProps): JSX.Element {
  const { threads, loading, error, selectedId, onSelect, searchQ, onSearchQChange, searchUnread, onToggleUnread, searchAllAccounts, onToggleAllAccounts, searching } = props;

  const searchActive = searchQ.trim().length > 0;

  // Barre de recherche + chips toujours visibles : « Non lus » filtre aussi la
  // liste du dossier hors recherche ; « Tous les comptes » n'a de sens qu'en
  // recherche (il élargit son périmètre), donc n'apparaît qu'avec une saisie.
  const header = (
    <div className="border-b border-border px-3 py-2">
      <div className="flex h-8 items-center gap-2 rounded-md border border-border bg-background px-2">
        <Search size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
        <input
          type="search"
          value={searchQ}
          onChange={(e) => onSearchQChange(e.target.value)}
          aria-label="Rechercher dans les emails"
          placeholder="Rechercher (expéditeur, sujet, contenu)…"
          className="w-full bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <FilterChip label="Non lus" active={searchUnread} onToggle={onToggleUnread} />
        {searchActive && (
          <FilterChip label="Tous les comptes" active={searchAllAccounts} onToggle={onToggleAllAccounts} />
        )}
        {searching && <span className="ml-auto text-xs text-muted-foreground">Recherche…</span>}
      </div>
    </div>
  );

  // En mode recherche, le skeleton/erreur du dossier ne s'applique pas aux résultats.
  if (loading && !searchActive) {
    return (
      <div className="flex flex-col">
        {header}
        <div data-testid="threadlist-skeleton" className="flex flex-col">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="border-b border-border px-3 py-3">
              <div className="mb-1.5 flex items-center gap-2">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="ml-auto h-3 w-10" />
              </div>
              <Skeleton className="mb-1 h-3.5 w-48" />
              <Skeleton className="h-3 w-40" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && !searchActive) {
    return (
      <div className="flex flex-col">
        {header}
        <p className="px-3 py-4 text-sm text-destructive">
          Boîte injoignable : impossible de charger les messages.
        </p>
      </div>
    );
  }

  if (threads.length === 0) {
    return (
      <div className="flex flex-col">
        {header}
        <p className="px-3 py-4 text-sm text-muted-foreground">
          {searchActive ? `Aucun résultat pour “${searchQ.trim()}”` : "Aucun email"}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {header}
      {threads.map((t) => {
        const selected = t.id === selectedId;
        const sender = t.from_name ?? t.from_addr ?? "(inconnu)";
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onSelect(t.id)}
            className={cn(
              "w-full border-b border-border px-3 py-3 text-left hover:bg-muted/50",
              selected && "bg-muted",
            )}
          >
            <div className="mb-1.5 flex items-center gap-2">
              {t.unread && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
              <span
                className={cn(
                  "truncate text-[12.5px] text-foreground",
                  t.unread && "font-medium",
                )}
              >
                {sender}
              </span>
              {t.has_attachments && (
                <Paperclip size={12} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
              )}
              <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                {formatThreadDate(t.last_message_at)}
              </span>
            </div>
            <p
              className={cn(
                "mb-1 text-[13px] leading-snug text-foreground",
                t.unread && "font-medium",
              )}
            >
              {t.subject}
            </p>
            {t.snippet && (
              <p className="line-clamp-1 text-xs leading-snug text-muted-foreground">{t.snippet}</p>
            )}
            {t.case_id && (
              <span className="mt-1.5 inline-flex items-center rounded bg-emerald-500/10 px-1.5 py-0.5 text-xs text-emerald-600">
                Lié
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
