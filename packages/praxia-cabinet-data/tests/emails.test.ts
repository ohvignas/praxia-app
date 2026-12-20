import { describe, it, expect } from "vitest";
import {
  EMAIL_BODY_TRUNCATE,
  listEmailAttachments,
  readEmailThread,
  searchEmails,
} from "../src/emails.js";
import { openTestCabinetDb } from "./helpers/test-db.js";

describe("emails", () => {
  it("searchEmails filtre par clientId", () => {
    const { db, cabinetId, clients, mail } = openTestCabinetDb();
    const client = clients.create({ cabinet_id: cabinetId, name: "C", contact: null });
    const other = clients.create({ cabinet_id: cabinetId, name: "D", contact: null });
    const account = mail.createAccount({
      cabinet_id: cabinetId,
      provider: "imap",
      email: "avocat@cab.fr",
      display_name: null,
      auth_blob: "{}",
    });
    const folder = mail.upsertFolder({
      account_id: account.id,
      remote_id: "inbox",
      name: "Boîte",
      role: "inbox",
      unread_count: 0,
    });
    const thread = mail.upsertThread({
      account_id: account.id,
      folder_id: folder.id,
      remote_id: "t1",
      subject: "Contrat important",
      snippet: "Bonjour",
      last_message_at: "2026-07-08T12:00:00.000Z",
      unread: true,
      has_attachments: false,
    });
    mail.linkThreadToClient({ id: thread.id, account_id: account.id, client_id: client.id });
    mail.upsertMessage({
      thread_id: thread.id,
      account_id: account.id,
      remote_id: "m1",
      from_name: "Exp",
      from_addr: "exp@x.fr",
      to_addrs: ["avocat@cab.fr"],
      cc_addrs: [],
      date: "2026-07-08T12:00:00.000Z",
      body_html: null,
      body_text: "Bonjour contrat",
      seen: false,
    });
    const t2 = mail.upsertThread({
      account_id: account.id,
      folder_id: folder.id,
      remote_id: "t2",
      subject: "Contrat autre client",
      snippet: null,
      last_message_at: "2026-07-08T11:00:00.000Z",
      unread: false,
      has_attachments: false,
    });
    mail.linkThreadToClient({ id: t2.id, account_id: account.id, client_id: other.id });
    mail.upsertMessage({
      thread_id: t2.id,
      account_id: account.id,
      remote_id: "m2",
      from_name: null,
      from_addr: "x@y.fr",
      to_addrs: [],
      cc_addrs: [],
      date: "2026-07-08T11:00:00.000Z",
      body_html: null,
      body_text: "contrat",
      seen: true,
    });

    const hits = searchEmails(db, { cabinetId, query: "contrat", clientId: client.id });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe(thread.id);
  }, 20_000);

  it("readEmailThread tronque body_text à 4000", () => {
    const { db, cabinetId, clients, mail } = openTestCabinetDb();
    const client = clients.create({ cabinet_id: cabinetId, name: "C", contact: null });
    const account = mail.createAccount({
      cabinet_id: cabinetId,
      provider: "imap",
      email: "avocat@cab.fr",
      display_name: null,
      auth_blob: "{}",
    });
    const folder = mail.upsertFolder({
      account_id: account.id,
      remote_id: "inbox",
      name: "Boîte",
      role: "inbox",
      unread_count: 0,
    });
    const thread = mail.upsertThread({
      account_id: account.id,
      folder_id: folder.id,
      remote_id: "t-long",
      subject: "Long",
      snippet: null,
      last_message_at: "2026-07-08T12:00:00.000Z",
      unread: false,
      has_attachments: false,
    });
    mail.linkThreadToClient({ id: thread.id, account_id: account.id, client_id: client.id });
    mail.upsertMessage({
      thread_id: thread.id,
      account_id: account.id,
      remote_id: "m-long",
      from_name: null,
      from_addr: "a@b.fr",
      to_addrs: [],
      cc_addrs: [],
      date: "2026-07-08T12:00:00.000Z",
      body_html: null,
      body_text: "x".repeat(5000),
      seen: true,
    });

    const result = readEmailThread(db, { cabinetId, threadId: thread.id });
    expect(result?.messages[0]?.bodyText).toHaveLength(EMAIL_BODY_TRUNCATE + 1);
    expect(result?.messages[0]?.bodyText?.endsWith("…")).toBe(true);
  });

  it("listEmailAttachments exclut content blob", () => {
    const { db, cabinetId, clients, mail } = openTestCabinetDb();
    const client = clients.create({ cabinet_id: cabinetId, name: "C", contact: null });
    const account = mail.createAccount({
      cabinet_id: cabinetId,
      provider: "imap",
      email: "avocat@cab.fr",
      display_name: null,
      auth_blob: "{}",
    });
    const folder = mail.upsertFolder({
      account_id: account.id,
      remote_id: "inbox",
      name: "Boîte",
      role: "inbox",
      unread_count: 0,
    });
    const thread = mail.upsertThread({
      account_id: account.id,
      folder_id: folder.id,
      remote_id: "t-pj",
      subject: "PJ",
      snippet: null,
      last_message_at: "2026-07-08T12:00:00.000Z",
      unread: false,
      has_attachments: true,
    });
    mail.linkThreadToClient({ id: thread.id, account_id: account.id, client_id: client.id });
    const msg = mail.upsertMessage({
      thread_id: thread.id,
      account_id: account.id,
      remote_id: "m-pj",
      from_name: null,
      from_addr: "a@b.fr",
      to_addrs: [],
      cc_addrs: [],
      date: "2026-07-08T12:00:00.000Z",
      body_html: null,
      body_text: "Voir PJ",
      seen: true,
    });
    mail.upsertAttachment({
      message_id: msg.id,
      remote_id: "a1",
      filename: "doc.pdf",
      mime: "application/pdf",
      size: 1024,
    });

    const attachments = listEmailAttachments(db, { cabinetId, threadId: thread.id });
    expect(attachments).toHaveLength(1);
    expect(attachments[0]).toMatchObject({
      filename: "doc.pdf",
      hasContent: false,
    });
    expect(attachments[0]).not.toHaveProperty("content");
  }, 20_000);
});
