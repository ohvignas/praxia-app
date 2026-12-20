import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { MailStore, parseEmailAddress } from "../../src/persistence/mail-store.js";

describe("parseEmailAddress", () => {
  it("extrait nom + email de « Nom <email> »", () => {
    expect(parseEmailAddress("Wise Business <noreply@wise.com>")).toEqual({ name: "Wise Business", email: "noreply@wise.com" });
  });
  it("email seul → name null", () => {
    expect(parseEmailAddress("a@x.fr")).toEqual({ name: null, email: "a@x.fr" });
  });
  it("chaîne sans @ → email vide", () => {
    expect(parseEmailAddress("(pas un email)")).toEqual({ name: null, email: "" });
  });
});

describe("MailStore.listContacts", () => {
  let store: MailStore;
  beforeEach(() => {
    const db = new Database(":memory:");
    db.exec(SCHEMA_SQL);
    db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab1','T',0,'2026-01-01T00:00:00.000Z')").run();
    store = new MailStore(db);
    const accId = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "moi@b.fr", display_name: null, auth_blob: "{}" }).id;
    const folder = store.upsertFolder({ account_id: accId, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
    const thread = store.upsertThread({ account_id: accId, folder_id: folder.id, remote_id: "T1", subject: "s", snippet: null, last_message_at: "2026-05-30T10:00:00.000Z", unread: false, has_attachments: false });
    store.upsertMessage({ thread_id: thread.id, account_id: accId, remote_id: "M1", from_name: null, from_addr: "Jeanne Exemple <jeanne.exemple@example.test>", to_addrs: ["moi@b.fr", "Me Berger <berger@x.fr>"], cc_addrs: ["copie@x.fr"], date: "2026-05-30T10:00:00.000Z", body_html: null, body_text: "hi", seen: true });
    store.upsertMessage({ thread_id: thread.id, account_id: accId, remote_id: "M2", from_name: null, from_addr: "jeanne.exemple@example.test", to_addrs: ["moi@b.fr"], cc_addrs: [], date: "2026-05-31T10:00:00.000Z", body_html: null, body_text: "hi2", seen: true });
  });

  it("retourne les contacts distincts (expéditeur + to + cc), dédupliqués par email", () => {
    const contacts = store.listContacts({ cabinet_id: "cab1" });
    const emails = contacts.map((c) => c.email).sort();
    expect(emails).toEqual(["berger@x.fr", "copie@x.fr", "jeanne.exemple@example.test", "moi@b.fr"]);
    const jeanne = contacts.find((c) => c.email === "jeanne.exemple@example.test");
    expect(jeanne?.name).toBe("Jeanne Exemple");
  });

  it("ne retourne rien pour un autre cabinet", () => {
    expect(store.listContacts({ cabinet_id: "autre" })).toEqual([]);
  });
});
