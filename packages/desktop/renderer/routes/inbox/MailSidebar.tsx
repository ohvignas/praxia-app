import {
  Archive,
  Bookmark,
  FileText,
  Folder,
  Inbox,
  Send,
  SquarePen,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { MailAccountDto, MailFolderDto } from "@/lib/api/mail";

interface MailSidebarProps {
  folders: readonly MailFolderDto[];
  activeFolderId: string | null;
  onSelectFolder: (id: string) => void;
  accounts: readonly MailAccountDto[];
  activeAccountId: string | null;
  onSelectAccount: (id: string) => void;
  onCompose: () => void;
}

const ROLE_ICONS: Record<string, LucideIcon> = {
  inbox: Inbox,
  sent: Send,
  drafts: FileText,
  archive: Archive,
  important: Bookmark,
};

// Libellés FR par rôle (les noms bruts du fournisseur — INBOX, SENT, DRAFT — sont
// remplacés ; les dossiers custom gardent leur nom).
const ROLE_LABEL: Record<string, string> = {
  inbox: "Boîte de réception",
  sent: "Envoyés",
  drafts: "Brouillons",
  archive: "Archives",
  important: "Important",
};

// Ordre d'affichage : standards d'abord (réception, envoyés, brouillons…), puis customs.
const ROLE_ORDER: Record<string, number> = { inbox: 0, sent: 1, drafts: 2, archive: 3, important: 4 };

function folderIcon(role: string): LucideIcon {
  return ROLE_ICONS[role] ?? Folder;
}

function folderLabel(role: string, name: string): string {
  return ROLE_LABEL[role] ?? name;
}

function statusDotClass(status: string): string {
  switch (status) {
    case "connected":
      return "bg-emerald-500";
    case "needs_reauth":
      return "bg-amber-500";
    default:
      return "bg-destructive";
  }
}

export function MailSidebar(props: MailSidebarProps): JSX.Element {
  const { folders, activeFolderId, onSelectFolder, accounts, activeAccountId, onSelectAccount, onCompose } = props;

  return (
    <aside className="flex w-[220px] shrink-0 flex-col border-r border-border bg-card">
      <div className="p-3 pb-2">
        <button
          type="button"
          onClick={onCompose}
          className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-primary text-[13px] font-medium text-primary-foreground hover:bg-primary/90"
        >
          <SquarePen size={14} strokeWidth={1.5} />
          Nouveau message
        </button>
      </div>

      <div className="flex-1 overflow-auto px-2">
        <nav className="flex flex-col gap-0.5 pt-2">
          {/* Dossiers standards (réception/envoyés/brouillons) toujours visibles ;
              les autres (spam, labels non synchronisés…) sont masqués s'ils sont vides. */}
          {folders
            .filter((f) => f.message_count > 0 || ["inbox", "sent", "drafts"].includes(f.role))
            .slice()
            .sort((a, b) => (ROLE_ORDER[a.role] ?? 99) - (ROLE_ORDER[b.role] ?? 99))
            .map((f) => {
            const Icon = folderIcon(f.role);
            const active = f.id === activeFolderId;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFolder(f.id)}
                className={cn(
                  "inline-flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px]",
                  active
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted/50",
                )}
              >
                <Icon size={14} strokeWidth={1.5} />
                <span className="flex-1 text-left">{folderLabel(f.role, f.name)}</span>
                {f.unread_count > 0 && (
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {f.unread_count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Dossiers liés — Phase 4 */}

        <div className="px-2 pb-1.5 pt-5 text-xs uppercase tracking-wider text-muted-foreground">
          Comptes
        </div>
        <div className="flex flex-col gap-0.5">
          {accounts.map((a) => {
            const active = a.id === activeAccountId;
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => onSelectAccount(a.id)}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px]",
                  active
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted/50",
                )}
              >
                <span className={cn("size-1.5 shrink-0 rounded-full", statusDotClass(a.status))} />
                <span className="truncate">{a.email}</span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
