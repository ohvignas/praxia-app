import type { MailStoreApi } from "../api/v1/praxia/context.js";
import type { MailProvider, FolderRole } from "./provider.js";

// Dossiers dont on synchronise le contenu (les autres — spam, labels custom — sont
// listés mais pas peuplés, et masqués côté UI s'ils sont vides).
const SYNCED_ROLES: ReadonlySet<FolderRole> = new Set<FolderRole>(["inbox", "sent", "drafts"]);

function maybeAutoLinkThread(args: {
  store: MailStoreApi;
  thread: { id: string; account_id: string; client_id: string | null };
  accountId: string;
  cabinet_id: string;
  from_addr: string;
}): void {
  if (args.thread.client_id) return;
  const clientId = args.store.resolveAutoLinkClientId?.({ cabinet_id: args.cabinet_id, from_addr: args.from_addr });
  if (clientId) {
    args.store.linkThreadToClient({ id: args.thread.id, account_id: args.accountId, client_id: clientId });
  }
}

export async function syncAccount(args: {
  store: MailStoreApi; provider: MailProvider; accountId: string; cabinet_id: string;
}): Promise<{ folders: number; threads: number; messages: number }> {
  const { store, provider, accountId } = args;
  let threadCount = 0;
  let msgCount = 0;
  const folders = await provider.listFolders();
  for (const f of folders) {
    const folder = store.upsertFolder({ account_id: accountId, remote_id: f.remote_id, name: f.name, role: f.role, unread_count: f.unread_count });
    if (!SYNCED_ROLES.has(f.role)) continue; // contenu : inbox + envoyés + brouillons
    const threads = await provider.listThreads({ folderRemoteId: f.remote_id, cursor: null });
    for (const t of threads) {
      const thread = store.upsertThread({ account_id: accountId, folder_id: folder.id, remote_id: t.remote_id, subject: t.subject, snippet: t.snippet, last_message_at: t.last_message_at, unread: t.unread, has_attachments: t.has_attachments });
      threadCount++;
      const messages = await provider.getMessages({ threadRemoteId: t.remote_id });
      let threadHasAttachments = thread.has_attachments;
      for (const m of messages) {
        const saved = store.upsertMessage({ thread_id: thread.id, account_id: accountId, remote_id: m.remote_id, from_name: m.from_name, from_addr: m.from_addr, to_addrs: m.to_addrs, cc_addrs: m.cc_addrs, date: m.date, body_html: m.body_html, body_text: m.body_text, seen: m.seen });
        msgCount++;
        for (const att of m.attachments) {
          const meta = store.upsertAttachment({ message_id: saved.id, remote_id: att.remote_id, filename: att.filename, mime: att.mime, size: att.size });
          if (att.content && !meta.has_content) {
            try {
              store.setAttachmentContent({ id: meta.id, content: att.content });
            } catch {
              // Taille > 50 Mo ou erreur d'écriture : on garde les métadonnées et on
              // continue — la sync ne doit pas échouer pour une seule pièce jointe.
            }
          }
          threadHasAttachments = true;
        }
      }
      // Recalcul du flag thread si des PJ ont été détectées sur ses messages
      // (cas Gmail : listThreads renvoie has_attachments=false, les PJ ne sont visibles qu'après getMessages)
      if (threadHasAttachments && !thread.has_attachments) {
        store.setThreadHasAttachments({ id: thread.id, value: true });
      }
      const firstMsg = messages[0];
      if (firstMsg) {
        maybeAutoLinkThread({
          store,
          thread,
          accountId,
          cabinet_id: args.cabinet_id,
          from_addr: firstMsg.from_addr,
        });
      }
    }
  }
  return { folders: folders.length, threads: threadCount, messages: msgCount };
}
