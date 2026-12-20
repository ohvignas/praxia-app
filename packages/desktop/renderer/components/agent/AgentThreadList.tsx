/**
 * AgentThreadList — liste des conversations de l'agent (assistant-ui).
 *
 * Monté DANS `<PraxiaAgentRuntime>` (même runtime) : la liste, le switch, la
 * suppression et l'épingle tapent sur le thread-list runtime déjà branché au
 * backend local chiffré (`/v1/agent/threads`). Le scope (cabinet ou dossier)
 * est porté par le runtime parent — ce composant n'a pas besoin du `caseId`.
 *
 * - « + Nouvelle conversation » → `ThreadListPrimitive.New`.
 * - Item : titre cliquable (`Trigger`+`Title`) → switch ; bouton supprimer
 *   (après confirmation, puis `threadListItem().delete()`) ; bouton épingler (custom : pas de primitive native → `patchThread`
 *   + `reload()` de la liste). Les épinglés remontent en tête (tri backend).
 * - Section « Archivées (N) » : repliable, affichée seulement si N > 0.
 *   Bouton Archiver sur chaque item régulier, bouton Désarchiver sur les archivés.
 */

import {
  ThreadListPrimitive,
  ThreadListItemPrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react";
import { Plus, Trash2, Pin, PinOff, Archive, ArchiveRestore, ChevronRight } from "lucide-react";
import { useCallback, useState, type ComponentProps } from "react";
import { patchThread } from "@/lib/agent/threads-api";
import { cn } from "@/lib/cn";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

/**
 * État d'un item tel que le passe le render-prop de `ThreadListPrimitive.Items`.
 * On l'infère du composant (et non du type public `ThreadListItemState`, qui
 * porte un `isMain` absent sur ce chemin) pour rester aligné avec la lib.
 */
type ItemRenderArg = Parameters<
  NonNullable<ComponentProps<typeof ThreadListPrimitive.Items>["children"]>
>[0];
type ThreadItemState = ItemRenderArg["threadListItem"];

export function AgentThreadList({ className }: { className?: string }) {
  const archivedCount = useAuiState((s) => s.threads.archivedThreadIds.length);
  const [archivesOpen, setArchivesOpen] = useState(false);

  return (
    <ThreadListPrimitive.Root
      className={cn("flex h-full min-h-0 flex-col gap-1.5 p-2", className)}
    >
      <ThreadListPrimitive.New asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          <Plus size={13} strokeWidth={1.5} />
          Nouvelle conversation
        </button>
      </ThreadListPrimitive.New>

      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <ThreadListPrimitive.Items>
          {({ threadListItem }) => (
            <ThreadItem item={threadListItem} archived={false} />
          )}
        </ThreadListPrimitive.Items>

        {archivedCount > 0 && (
          <div className="mt-1">
            <button
              type="button"
              aria-expanded={archivesOpen}
              onClick={() => setArchivesOpen((v) => !v)}
              className="flex w-full items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ChevronRight
                size={13}
                strokeWidth={1.5}
                className={cn(
                  "shrink-0 transition-transform duration-150",
                  archivesOpen && "rotate-90",
                )}
              />
              <span>Archivées</span>
              <span className="ml-0.5 tabular-nums">({archivedCount})</span>
            </button>

            {archivesOpen && (
              <div className="mt-0.5 flex flex-col gap-0.5">
                <ThreadListPrimitive.Items archived>
                  {({ threadListItem }) => (
                    <ThreadItem item={threadListItem} archived />
                  )}
                </ThreadListPrimitive.Items>
              </div>
            )}
          </div>
        )}
      </div>
    </ThreadListPrimitive.Root>
  );
}

const dateFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit",
  month: "short",
});

function formatThreadDate(updatedAt: unknown): string | null {
  if (typeof updatedAt !== "string" || !updatedAt) return null;
  try {
    return dateFormatter.format(new Date(updatedAt));
  } catch {
    return null;
  }
}

function ThreadItem({
  item,
  archived,
}: {
  item: ThreadItemState;
  archived: boolean;
}) {
  const aui = useAui();
  const pinned = item.custom?.pinned === true;
  const remoteId = item.remoteId;
  const dateLabel = formatThreadDate(item.custom?.updatedAt);
  // Suppression définitive : jamais au premier clic (cf. ConfirmDialog).
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Pas de primitive d'épingle : PATCH la colonne `pinned` puis recharge la
  // liste (re-fetch + re-tri backend, épinglés d'abord). `reload()` ré-appelle
  // `adapter.list()`. Sans `remoteId` (fil neuf pas encore persisté) : no-op.
  // Échec réseau : tracé (pas d'infra toast) + reload quand même, pour que
  // l'UI se resynchronise sur la vérité serveur au lieu de mentir.
  const togglePin = useCallback(async () => {
    if (!remoteId) return;
    try {
      await patchThread(remoteId, { pinned: !pinned });
    } catch (err) {
      console.error("[agent] échec de l'épinglage du fil", err);
    }
    try {
      await aui.threads().reload();
    } catch (err) {
      console.error("[agent] échec du rechargement de la liste de fils", err);
    }
  }, [aui, pinned, remoteId]);

  return (
    <ThreadListItemPrimitive.Root className="group flex items-center gap-2 rounded-md px-1 hover:bg-muted data-[active]:bg-muted">
      <ThreadListItemPrimitive.Trigger className="flex min-w-0 flex-1 flex-col px-1.5 py-1.5 text-left">
        {/* Titre compact : sans contrainte, le primitive hérite d'une grande
            police et déborde sur 3-4 lignes. On borne à 13px + 2 lignes max. */}
        <span className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground">
          <ThreadListItemPrimitive.Title fallback="Nouvelle conversation" />
        </span>
        {dateLabel && (
          <time
            dateTime={typeof item.custom?.updatedAt === "string" ? item.custom.updatedAt : undefined}
            className="text-xs tabular-nums text-muted-foreground"
          >
            {dateLabel}
          </time>
        )}
      </ThreadListItemPrimitive.Trigger>

      {!archived && (
        <button
          type="button"
          onClick={() => void togglePin()}
          aria-label={pinned ? "Désépingler" : "Épingler"}
          title={pinned ? "Désépingler" : "Épingler"}
          className={cn(
            "hit-44 grid size-8 shrink-0 place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground focus-visible:opacity-100",
            pinned ? "opacity-100" : "opacity-0 group-hover:opacity-100",
          )}
        >
          {pinned ? (
            <PinOff size={13} strokeWidth={1.5} />
          ) : (
            <Pin size={13} strokeWidth={1.5} />
          )}
        </button>
      )}

      {archived ? (
        <ThreadListItemPrimitive.Unarchive asChild>
          <button
            type="button"
            aria-label="Désarchiver la conversation"
            title="Désarchiver"
            className="hit-44 grid size-8 shrink-0 place-items-center rounded text-muted-foreground opacity-0 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
          >
            <ArchiveRestore size={13} strokeWidth={1.5} />
          </button>
        </ThreadListItemPrimitive.Unarchive>
      ) : (
        <ThreadListItemPrimitive.Archive asChild>
          <button
            type="button"
            aria-label="Archiver la conversation"
            title="Archiver"
            className="hit-44 grid size-8 shrink-0 place-items-center rounded text-muted-foreground opacity-0 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
          >
            <Archive size={13} strokeWidth={1.5} />
          </button>
        </ThreadListItemPrimitive.Archive>
      )}

      <button
        type="button"
        onClick={() => setConfirmDelete(true)}
        aria-label="Supprimer la conversation"
        title="Supprimer"
        className="hit-44 grid size-8 shrink-0 place-items-center rounded text-muted-foreground opacity-0 hover:bg-background hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
      >
        <Trash2 size={13} strokeWidth={1.5} />
      </button>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Supprimer cette conversation ?"
        description="La conversation et ses messages seront effacés de ce Mac. Cette action est définitive."
        confirmLabel="Supprimer"
        destructive
        onConfirm={() => aui.threadListItem().delete()}
        failureMessage="La conversation n'a pas pu être supprimée. Réessayez."
      />
    </ThreadListItemPrimitive.Root>
  );
}
