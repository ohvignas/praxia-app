import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { MailStore } from "../../src/persistence/mail-store.js";

function freshStore() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab1','Test',0,'2026-01-01T00:00:00.000Z')").run();
  return new MailStore(db);
}

describe("MailStore — accounts", () => {
  let store: MailStore;
  beforeEach(() => { store = freshStore(); });

  it("crée et liste un compte (sans fuiter auth_blob)", () => {
    const acc = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "a@b.fr", display_name: "Me Vasseur", auth_blob: JSON.stringify({ host: "imap.b.fr" }) });
    expect(acc.id).toBeTruthy();
    expect(acc.status).toBe("connected");
    const list = store.listAccounts({ cabinet_id: "cab1" });
    expect(list).toHaveLength(1);
    expect(list[0]?.email).toBe("a@b.fr");
    expect((list[0] as unknown as Record<string, unknown>).auth_blob).toBeUndefined();
  });

  it("getAccountAuth renvoie le blob", () => {
    const acc = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "a@b.fr", display_name: null, auth_blob: JSON.stringify({ pass: "secret" }) });
    expect((JSON.parse(store.getAccountAuth({ id: acc.id, cabinet_id: "cab1" })!) as { pass?: string }).pass).toBe("secret");
  });

  it("updateAccountStatus → needs_reauth", () => {
    const acc = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "a@b.fr", display_name: null, auth_blob: "{}" });
    store.updateAccountStatus({ id: acc.id, cabinet_id: "cab1", status: "needs_reauth" });
    expect(store.listAccounts({ cabinet_id: "cab1" })[0]?.status).toBe("needs_reauth");
  });

  it("deleteAccount supprime le compte (true) et false si inconnu", () => {
    const acc = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "a@b.fr", display_name: null, auth_blob: "{}" });
    expect(store.deleteAccount({ id: acc.id, cabinet_id: "cab1" })).toBe(true);
    expect(store.listAccounts({ cabinet_id: "cab1" })).toHaveLength(0);
    expect(store.deleteAccount({ id: "nope", cabinet_id: "cab1" })).toBe(false);
  });
});
