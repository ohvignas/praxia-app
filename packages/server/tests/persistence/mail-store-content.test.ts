import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { MailStore } from "../../src/persistence/mail-store.js";

function seeded() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab1','T',0,'2026-01-01T00:00:00.000Z')").run();
  const store = new MailStore(db);
  const acc = store.createAccount({ cabinet_id: "cab1", provider: "imap", email: "a@b.fr", display_name: null, auth_blob: "{}" });
  return { db, store, accountId: acc.id };
}

describe("MailStore — content", () => {
  let ctx: ReturnType<typeof seeded>;
  beforeEach(() => { ctx = seeded(); });

  it("upsertFolder idempotent par (account, remote_id)", () => {
    const f1 = ctx.store.upsertFolder({ account_id: ctx.accountId, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 12 });
    const f2 = ctx.store.upsertFolder({ account_id: ctx.accountId, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 5 });
    expect(f1.id).toBe(f2.id);
    const folders = ctx.store.listFolders({ account_id: ctx.accountId });
    expect(folders).toHaveLength(1);
    expect(folders[0]?.unread_count).toBe(5);
  });

  it("upsert thread + message, idempotent", () => {
    const folder = ctx.store.upsertFolder({ account_id: ctx.accountId, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
    const thread = ctx.store.upsertThread({ account_id: ctx.accountId, folder_id: folder.id, remote_id: "T1", subject: "RE : Mémoire", snippet: "Maître…", last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: true });
    const msg = { thread_id: thread.id, account_id: ctx.accountId, remote_id: "M1", from_name: "Me Berger", from_addr: "a.berger@x.fr", to_addrs: ["h@b.fr"], cc_addrs: [] as string[], date: "2026-05-30T10:14:00.000Z", body_html: "<p>Bonjour</p>", body_text: "Bonjour", seen: false };
    ctx.store.upsertMessage(msg);
    ctx.store.upsertMessage({ ...msg, seen: true });
    const threads = ctx.store.listThreads({ account_id: ctx.accountId, folder_id: folder.id });
    expect(threads).toHaveLength(1);
    expect(threads[0]?.subject).toBe("RE : Mémoire");
    const msgs = ctx.store.listMessages({ thread_id: thread.id, account_id: ctx.accountId });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.seen).toBe(true);
    expect(msgs[0]?.to_addrs).toEqual(["h@b.fr"]);
  });

  it("markThreadSeen → unread false", () => {
    const folder = ctx.store.upsertFolder({ account_id: ctx.accountId, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
    const thread = ctx.store.upsertThread({ account_id: ctx.accountId, folder_id: folder.id, remote_id: "T1", subject: "s", snippet: null, last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: false });
    ctx.store.markThreadSeen({ id: thread.id, account_id: ctx.accountId });
    expect(ctx.store.listThreads({ account_id: ctx.accountId, folder_id: folder.id })[0]?.unread).toBe(false);
  });

  it("linkThreadToCase persiste case_id", () => {
    const folder = ctx.store.upsertFolder({ account_id: ctx.accountId, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
    const thread = ctx.store.upsertThread({ account_id: ctx.accountId, folder_id: folder.id, remote_id: "T1", subject: "s", snippet: null, last_message_at: "2026-05-30T10:14:00.000Z", unread: false, has_attachments: false });
    // case_id FK référence case_file ; better-sqlite3-multiple-ciphers active foreign_keys par défaut,
    // donc on insère un dossier minimal pour respecter la contrainte.
    ctx.db.prepare("INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES ('case-1','cab1','REF','C','M','normal',1,0,'2026-01-01T00:00:00.000Z')").run();
    ctx.store.linkThreadToCase({ id: thread.id, account_id: ctx.accountId, case_id: "case-1" });
    expect(ctx.store.listThreads({ account_id: ctx.accountId, folder_id: folder.id })[0]?.case_id).toBe("case-1");
  });
});

// ----- attachments -----

function seededAttachments() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','CabA',0,'2026-01-01T00:00:00.000Z')").run();
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-AUTRE','CabB',0,'2026-01-01T00:00:00.000Z')").run();
  const store = new MailStore(db);
  const acc = store.createAccount({ cabinet_id: "cab-1", provider: "imap", email: "a@b.fr", display_name: null, auth_blob: "{}" });
  const folder = store.upsertFolder({ account_id: acc.id, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
  const thread = store.upsertThread({ account_id: acc.id, folder_id: folder.id, remote_id: "T1", subject: "s", snippet: null, last_message_at: "2026-05-30T10:00:00.000Z", unread: false, has_attachments: true });
  const m1 = store.upsertMessage({ thread_id: thread.id, account_id: acc.id, remote_id: "M1", from_name: null, from_addr: "x@y.fr", to_addrs: [], cc_addrs: [], date: "2026-05-30T10:00:00.000Z", body_html: null, body_text: null, seen: false });
  return { db, store, m1 };
}

describe("MailStore — attachments", () => {
  it("upsert + liste les PJ d'un message (idempotent par remote_id)", () => {
    const { store, m1 } = seededAttachments();
    const a = store.upsertAttachment({ message_id: m1.id, remote_id: "att-1", filename: "PV.pdf", mime: "application/pdf", size: 12345 });
    store.upsertAttachment({ message_id: m1.id, remote_id: "att-1", filename: "PV.pdf", mime: "application/pdf", size: 12345 });
    const list = store.listAttachments({ message_id: m1.id });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: a.id, filename: "PV.pdf", mime: "application/pdf", size: 12345, has_content: false });
  });

  it("getAttachment est cabinet-scopé (IDOR) et expose le contenu caché", () => {
    const { store, m1 } = seededAttachments();
    const a = store.upsertAttachment({ message_id: m1.id, remote_id: "att-2", filename: "x.pdf", mime: "application/pdf", size: 3 });
    store.setAttachmentContent({ id: a.id, content: Buffer.from("abc") });
    const ok = store.getAttachment({ id: a.id, cabinet_id: "cab-1" });
    expect(ok?.content?.toString()).toBe("abc");
    expect(store.getAttachment({ id: a.id, cabinet_id: "cab-AUTRE" })).toBeNull();
  });

  it("upsertAttachment après setAttachmentContent retourne has_content: true (idempotence)", () => {
    const { store, m1 } = seededAttachments();
    const a = store.upsertAttachment({ message_id: m1.id, remote_id: "att-3", filename: "doc.pdf", mime: "application/pdf", size: 100 });
    store.setAttachmentContent({ id: a.id, content: Buffer.from("data") });
    // ré-upsert : le contenu ne doit pas être écrasé et has_content doit être vrai
    const updated = store.upsertAttachment({ message_id: m1.id, remote_id: "att-3", filename: "doc-v2.pdf", mime: "application/pdf", size: 100 });
    expect(updated.has_content).toBe(true);
    const list = store.listAttachments({ message_id: m1.id });
    expect(list).toHaveLength(1);
    expect(list[0]?.has_content).toBe(true);
  });

  it("setAttachmentContent rejette les PJ > 50 Mo", () => {
    const { store, m1 } = seededAttachments();
    const a = store.upsertAttachment({ message_id: m1.id, remote_id: "att-big", filename: "big.bin", mime: "application/octet-stream", size: 51 * 1024 * 1024 });
    expect(() =>
      store.setAttachmentContent({ id: a.id, content: Buffer.alloc(51 * 1024 * 1024) }),
    ).toThrow("50 Mo");
  });
});

// ----- searchThreads -----

function seededSearch() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  // Cabinet A
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','CabA',0,'2026-01-01T00:00:00.000Z')").run();
  // Cabinet B (isolation multi-cabinet)
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','CabB',0,'2026-01-01T00:00:00.000Z')").run();
  const store = new MailStore(db);

  const accA = store.createAccount({ cabinet_id: "cab-1", provider: "imap", email: "a@cab.fr", display_name: null, auth_blob: "{}" });
  const accB = store.createAccount({ cabinet_id: "cab-2", provider: "imap", email: "b@cab.fr", display_name: null, auth_blob: "{}" });

  const folderA = store.upsertFolder({ account_id: accA.id, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
  const folderB = store.upsertFolder({ account_id: accB.id, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });

  // t1 : correspond par sujet ("Audit Qualiopi")
  const t1 = store.upsertThread({ account_id: accA.id, folder_id: folderA.id, remote_id: "t1", subject: "Audit Qualiopi", snippet: "RAS", last_message_at: "2026-05-01T10:00:00.000Z", unread: true, has_attachments: false });
  // t2 : correspond par snippet ("facture mars")
  const t2 = store.upsertThread({ account_id: accA.id, folder_id: folderA.id, remote_id: "t2", subject: "Facturation", snippet: "facture mars en attente", last_message_at: "2026-05-02T10:00:00.000Z", unread: false, has_attachments: false });
  // t3 : correspond par corps de message ("code promo NYX")
  const t3 = store.upsertThread({ account_id: accA.id, folder_id: folderA.id, remote_id: "t3", subject: "Offre partenaire", snippet: "voir ci-dessous", last_message_at: "2026-05-03T10:00:00.000Z", unread: true, has_attachments: false });
  store.upsertMessage({ thread_id: t3.id, account_id: accA.id, remote_id: "m3", from_name: "Promo", from_addr: "promo@nyx.fr", to_addrs: ["a@cab.fr"], cc_addrs: [], date: "2026-05-03T10:00:00.000Z", body_html: null, body_text: "Votre code promo NYX est actif", seen: true });

  // t1 a aussi un message body_text "pv de clôture à signer" (pour test multi-mots champs croisés)
  store.upsertMessage({ thread_id: t1.id, account_id: accA.id, remote_id: "m1", from_name: "Me Dupont", from_addr: "dupont@cab.fr", to_addrs: ["a@cab.fr"], cc_addrs: [], date: "2026-05-01T10:00:00.000Z", body_html: null, body_text: "pv de clôture à signer", seen: false });

  // t4 dans cabinet B (isolation)
  store.upsertThread({ account_id: accB.id, folder_id: folderB.id, remote_id: "t4-B", subject: "Audit Qualiopi cabinet B", snippet: null, last_message_at: "2026-05-04T10:00:00.000Z", unread: false, has_attachments: false });

  return { db, store, accAId: accA.id, t1, t2, t3 };
}

describe("MailStore — searchThreads", () => {
  let ctx: ReturnType<typeof seededSearch>;
  beforeEach(() => { ctx = seededSearch(); });

  it("trouve par sujet (insensible à la casse)", () => {
    const hits = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "qualiopi" });
    expect(hits.map((t) => t.remote_id)).toEqual(["t1"]);
  });

  it("trouve par snippet", () => {
    const hits = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "facture mars" });
    expect(hits.map((t) => t.remote_id)).toEqual(["t2"]);
  });

  it("trouve par corps de message", () => {
    const hits = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "promo NYX" });
    expect(hits.map((t) => t.remote_id)).toEqual(["t3"]);
  });

  it("filtre unreadOnly — ne retourne que les non-lus", () => {
    const unread = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "", unreadOnly: true });
    expect(unread.every((t) => t.unread)).toBe(true);
    // t1 et t3 sont unread=true, t2 est false
    expect(unread.map((t) => t.remote_id).sort()).toEqual(["t1", "t3"].sort());
  });

  it("filtre account_id — limite à un compte précis", () => {
    // Crée un 2e compte dans cab-1 avec un thread portant un sujet similaire
    const accC = ctx.store.createAccount({ cabinet_id: "cab-1", provider: "imap", email: "c@cab.fr", display_name: null, auth_blob: "{}" });
    const folderC = ctx.store.upsertFolder({ account_id: accC.id, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
    ctx.store.upsertThread({ account_id: accC.id, folder_id: folderC.id, remote_id: "t5-C", subject: "Audit interne compte C", snippet: null, last_message_at: "2026-05-05T10:00:00.000Z", unread: false, has_attachments: false });

    // Sans filtre : les deux comptes de cab-1 matchent "Audit"
    const all = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "Audit" });
    expect(all.map((t) => t.remote_id).sort()).toEqual(["t1", "t5-C"].sort());

    // Avec account_id : seul le thread du compte A reste
    const hits = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "Audit", account_id: ctx.accAId });
    expect(hits.map((t) => t.remote_id)).toEqual(["t1"]);
    expect(hits.every((t) => t.account_id === ctx.accAId)).toBe(true);
  });

  it("filtre case_id — ne retourne que les threads liés au dossier", () => {
    // case_id FK référence case_file → on insère un dossier minimal (cf. test linkThreadToCase)
    ctx.db.prepare("INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES ('case-s1','cab-1','REF','C','M','normal',1,0,'2026-01-01T00:00:00.000Z')").run();
    ctx.store.linkThreadToCase({ id: ctx.t2.id, account_id: ctx.accAId, case_id: "case-s1" });

    const hits = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "", case_id: "case-s1" });
    expect(hits.map((t) => t.remote_id)).toEqual(["t2"]);
  });

  it("isolation multi-cabinet — cab-2 ne voit pas les threads de cab-1", () => {
    // "Audit" existe dans cab-1 (t1) ET dans cab-2 (t4-B)
    const hitsCabA = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "Audit" });
    expect(hitsCabA.map((t) => t.remote_id)).toEqual(["t1"]);
    const hitsCabB = ctx.store.searchThreads({ cabinet_id: "cab-2", query: "Audit" });
    expect(hitsCabB.map((t) => t.remote_id)).toEqual(["t4-B"]);
  });

  it("query vide sans filtre retourne tous les threads du cabinet", () => {
    const all = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "" });
    expect(all.map((t) => t.remote_id).sort()).toEqual(["t1", "t2", "t3"].sort());
  });

  it("résultats triés par date décroissante", () => {
    const all = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "" });
    const dates = all.map((t) => Date.parse(t.last_message_at));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
  });

  it("recherche multi-mots : chaque terme doit matcher quelque part (ET entre termes, champs croisés)", () => {
    // "audit qualiopi" : les deux termes sont dans le sujet de t1 → 1 résultat
    const hits = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "audit qualiopi" });
    expect(hits.map((t) => t.remote_id)).toEqual(["t1"]);

    // terme présent + terme absent → 0 résultat
    expect(ctx.store.searchThreads({ cabinet_id: "cab-1", query: "qualiopi inexistant" })).toEqual([]);

    // champs croisés : "qualiopi" dans le sujet de t1, "clôture" dans le body d'un message de t1
    const cross = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "qualiopi clôture" });
    expect(cross.map((t) => t.remote_id)).toEqual(["t1"]);

    // phrase naturelle multi-mots : "audit qualiopi clôture" → uniquement t1
    const long = ctx.store.searchThreads({ cabinet_id: "cab-1", query: "audit qualiopi clôture" });
    expect(long.map((t) => t.remote_id)).toEqual(["t1"]);
  });
});
