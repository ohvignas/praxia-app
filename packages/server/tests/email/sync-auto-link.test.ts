import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { MailStore } from "../../src/persistence/mail-store.js";
import { syncAccount } from "../../src/email/sync-engine.js";
import type { MailProvider } from "../../src/email/provider.js";

describe("syncAccount auto-link client", () => {
  let store: MailStore;
  let accountId: string;
  let folderId: string;
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(":memory:");
    db.exec(SCHEMA_SQL);
    db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab1','T',0,'2026-01-01T00:00:00.000Z')").run();
    db.prepare(
      "INSERT INTO client (id, cabinet_id, name, contact, emails, is_seed, created_at) VALUES ('cl-1','cab1','Dupont',NULL,'[\"dupont@x.fr\"]',0,'2026-01-01')",
    ).run();
    store = new MailStore(db);
    accountId = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "h@b.fr", display_name: null, auth_blob: "{}" }).id;
    folderId = store.upsertFolder({ account_id: accountId, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 }).id;
  });

  it("lie automatiquement le thread au client quand from_addr correspond", async () => {
    const provider: MailProvider = {
      verify: () => Promise.resolve(true),
      listFolders: () => Promise.resolve([{ remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 }]),
      listThreads: () => Promise.resolve([{ remote_id: "T1", subject: "Sujet", snippet: null, last_message_at: "2026-05-30T10:14:00.000Z", unread: false, has_attachments: false }]),
      getMessages: () => Promise.resolve([{ remote_id: "M1", from_name: "Dupont", from_addr: "dupont@x.fr", to_addrs: [], cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: null, body_text: "Bonjour", seen: true, attachments: [] }]),
      send: () => Promise.resolve(),
      fetchAttachment: () => Promise.resolve(Buffer.from("x")),
    };
    await syncAccount({ store, provider, accountId, cabinet_id: "cab1" });
    const threads = store.listThreads({ account_id: accountId, folder_id: folderId });
    expect(threads[0]?.client_id).toBe("cl-1");
  });

  it("ne remplace pas un client_id déjà posé manuellement", async () => {
    db.prepare(
      "INSERT INTO client (id, cabinet_id, name, contact, emails, is_seed, created_at) VALUES ('cl-2','cab1','Autre',NULL,'[\"autre@y.fr\"]',0,'2026-01-01')",
    ).run();
    const provider: MailProvider = {
      verify: () => Promise.resolve(true),
      listFolders: () => Promise.resolve([{ remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 }]),
      listThreads: () => Promise.resolve([{ remote_id: "T1", subject: "Sujet", snippet: null, last_message_at: "2026-05-30T10:14:00.000Z", unread: false, has_attachments: false }]),
      getMessages: () => Promise.resolve([{ remote_id: "M1", from_name: "Dupont", from_addr: "dupont@x.fr", to_addrs: [], cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: null, body_text: "Bonjour", seen: true, attachments: [] }]),
      send: () => Promise.resolve(),
      fetchAttachment: () => Promise.resolve(Buffer.from("x")),
    };
    await syncAccount({ store, provider, accountId, cabinet_id: "cab1" });
    const threadId = store.listThreads({ account_id: accountId, folder_id: folderId })[0]!.id;
    store.linkThreadToClient({ id: threadId, account_id: accountId, client_id: "cl-2" });
    await syncAccount({ store, provider, accountId, cabinet_id: "cab1" });
    const after = store.getThread({ id: threadId, cabinet_id: "cab1" });
    expect(after?.client_id).toBe("cl-2");
  });
});
