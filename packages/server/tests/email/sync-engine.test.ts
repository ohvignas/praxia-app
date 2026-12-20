import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { MailStore } from "../../src/persistence/mail-store.js";
import { syncAccount } from "../../src/email/sync-engine.js";
import type { MailProvider } from "../../src/email/provider.js";

const fakeProvider: MailProvider = {
  verify: () => Promise.resolve(true),
  listFolders: () => Promise.resolve([{ remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 1 }]),
  listThreads: () => Promise.resolve([{ remote_id: "T1", subject: "RE: Mémoire", snippet: "Maître…", last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: false }]),
  getMessages: () => Promise.resolve([{ remote_id: "M1", from_name: "Me Berger", from_addr: "a@x.fr", to_addrs: ["h@b.fr"], cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: "<p>hi</p>", body_text: "hi", seen: false, attachments: [] }]),
  send: () => Promise.resolve(),
  fetchAttachment: () => Promise.resolve(Buffer.from("hello")),
};

describe("syncAccount", () => {
  let store: MailStore; let accountId: string;
  beforeEach(() => {
    const db = new Database(":memory:"); db.exec(SCHEMA_SQL);
    db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab1','T',0,'2026-01-01T00:00:00.000Z')").run();
    store = new MailStore(db);
    accountId = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "h@b.fr", display_name: null, auth_blob: "{}" }).id;
  });

  it("écrit dossiers/threads/messages et est idempotent", async () => {
    await syncAccount({ store, provider: fakeProvider, accountId, cabinet_id: "cab1" });
    await syncAccount({ store, provider: fakeProvider, accountId, cabinet_id: "cab1" });
    const folders = store.listFolders({ account_id: accountId });
    expect(folders).toHaveLength(1);
    const folderId = folders[0]?.id as string;
    const threads = store.listThreads({ account_id: accountId, folder_id: folderId });
    expect(threads).toHaveLength(1);
    const threadId = threads[0]?.id as string;
    expect(store.listMessages({ thread_id: threadId, account_id: accountId })).toHaveLength(1);
  });

  it("synchronise le contenu de inbox/sent/drafts mais pas les autres dossiers (spam, labels)", async () => {
    const multiFolder: MailProvider = {
      ...fakeProvider,
      listFolders: () => Promise.resolve([
        { remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 },
        { remote_id: "SENT", name: "Sent", role: "sent", unread_count: 0 },
        { remote_id: "DRAFT", name: "Drafts", role: "drafts", unread_count: 0 },
        { remote_id: "SPAM", name: "Spam", role: "custom", unread_count: 0 },
      ]),
      // thread/message distincts par dossier (sinon l'upsert par remote_id collisionne)
      listThreads: (args) => Promise.resolve([
        { remote_id: `T-${args.folderRemoteId}`, subject: "s", snippet: null, last_message_at: "2026-05-30T10:14:00.000Z", unread: false, has_attachments: false },
      ]),
      getMessages: (args) => Promise.resolve([
        { remote_id: `M-${args.threadRemoteId}`, from_name: null, from_addr: "a@x.fr", to_addrs: [], cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: null, body_text: "hi", seen: true, attachments: [] },
      ]),
    };
    await syncAccount({ store, provider: multiFolder, accountId, cabinet_id: "cab1" });
    const byRemote = (r: string) =>
      store.listFolders({ account_id: accountId }).find((f) => f.remote_id === r);
    expect(byRemote("INBOX")?.message_count).toBe(1);
    expect(byRemote("SENT")?.message_count).toBe(1);
    expect(byRemote("DRAFT")?.message_count).toBe(1);
    // SPAM listé mais vide (non synchronisé) → masqué côté UI.
    expect(byRemote("SPAM")?.message_count).toBe(0);
  });

  it("persiste les métadonnées de PJ et corrige has_attachments du thread", async () => {
    // Simule un provider Gmail : listThreads renvoie has_attachments=false (limitation metadata),
    // mais getMessages expose les pièces jointes réelles sur les messages.
    const providerWithAtts: MailProvider = {
      ...fakeProvider,
      listThreads: () => Promise.resolve([{
        remote_id: "T1", subject: "RE: Mémoire", snippet: "Maître…",
        last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: false,
      }]),
      getMessages: () => Promise.resolve([{
        remote_id: "M1", from_name: "Me Berger", from_addr: "a@x.fr", to_addrs: ["h@b.fr"],
        cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: "<p>hi</p>", body_text: "hi", seen: false,
        attachments: [
          { remote_id: "att-1", filename: "PV.pdf", mime: "application/pdf", size: 5, content: null },
          { remote_id: "att-2", filename: "scan.png", mime: "image/png", size: 9, content: Buffer.from("png-bytes") },
        ],
      }]),
    };
    await syncAccount({ store, provider: providerWithAtts, accountId, cabinet_id: "cab1" });
    const folders = store.listFolders({ account_id: accountId });
    const inboxId = folders[0]!.id;
    const threads = store.listThreads({ account_id: accountId, folder_id: inboxId });
    // has_attachments doit être recalculé à true même si listThreads avait renvoyé false
    expect(threads[0]!.has_attachments).toBe(true);
    const msgs = store.listMessages({ thread_id: threads[0]!.id, account_id: accountId });
    const atts = store.listAttachments({ message_id: msgs[0]!.id });
    expect(atts).toHaveLength(2);
    // att-2 avait un Buffer → contenu stocké directement (cas IMAP)
    expect(atts.find((a) => a.remote_id === "att-2")!.has_content).toBe(true);
    // att-1 sans contenu (cas Gmail : téléchargement à la demande)
    expect(atts.find((a) => a.remote_id === "att-1")!.has_content).toBe(false);
  });

  it("re-sync idempotente : pas de doublon de PJ, contenu conservé", async () => {
    const providerWithAtts: MailProvider = {
      ...fakeProvider,
      listThreads: () => Promise.resolve([{
        remote_id: "T1", subject: "RE: Mémoire", snippet: "Maître…",
        last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: false,
      }]),
      getMessages: () => Promise.resolve([{
        remote_id: "M1", from_name: "Me Berger", from_addr: "a@x.fr", to_addrs: ["h@b.fr"],
        cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: "<p>hi</p>", body_text: "hi", seen: false,
        attachments: [
          { remote_id: "att-1", filename: "PV.pdf", mime: "application/pdf", size: 5, content: null },
          { remote_id: "att-2", filename: "scan.png", mime: "image/png", size: 9, content: Buffer.from("png-bytes") },
        ],
      }]),
    };
    await syncAccount({ store, provider: providerWithAtts, accountId, cabinet_id: "cab1" });
    await syncAccount({ store, provider: providerWithAtts, accountId, cabinet_id: "cab1" });
    const folders = store.listFolders({ account_id: accountId });
    const inboxId = folders[0]!.id;
    const threads = store.listThreads({ account_id: accountId, folder_id: inboxId });
    const msgs = store.listMessages({ thread_id: threads[0]!.id, account_id: accountId });
    const atts = store.listAttachments({ message_id: msgs[0]!.id });
    // Pas de doublon : toujours 2 PJ
    expect(atts).toHaveLength(2);
    // Le contenu de att-2 est conservé après la 2e sync
    expect(atts.find((a) => a.remote_id === "att-2")!.has_content).toBe(true);
    expect(threads[0]!.has_attachments).toBe(true);
  });
});
