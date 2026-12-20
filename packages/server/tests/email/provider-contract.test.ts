import { describe, it, expect } from "vitest";
import type { MailProvider, RawFolder, RawThread, RawMessage } from "../../src/email/provider.js";

class FakeProvider implements MailProvider {
  verify() { return Promise.resolve(true); }
  listFolders(): Promise<RawFolder[]> { return Promise.resolve([{ remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 1 }]); }
  listThreads(): Promise<RawThread[]> { return Promise.resolve([{ remote_id: "T1", subject: "s", snippet: null, last_message_at: "2026-01-01T00:00:00.000Z", unread: true, has_attachments: false }]); }
  getMessages(): Promise<RawMessage[]> { return Promise.resolve([{ remote_id: "M1", from_name: "X", from_addr: "x@y.fr", to_addrs: ["a@b.fr"], cc_addrs: [], date: "2026-01-01T00:00:00.000Z", body_html: "<p>hi</p>", body_text: "hi", seen: false, attachments: [{ remote_id: "A1", filename: "f.pdf", mime: "application/pdf", size: 5, content: null }] }]); }
  send() { return Promise.resolve(); }
  fetchAttachment(): Promise<Buffer> { return Promise.resolve(Buffer.from("hello")); }
}

describe("MailProvider contract", () => {
  it("implémente toutes les méthodes", async () => {
    const p: MailProvider = new FakeProvider();
    expect(await p.verify()).toBe(true);
    expect((await p.listFolders())[0]?.role).toBe("inbox");
    expect((await p.listThreads({ folderRemoteId: "INBOX", cursor: null })).length).toBe(1);
    expect((await p.getMessages({ threadRemoteId: "T1" }))[0]?.remote_id).toBe("M1");
    expect((await p.fetchAttachment({ messageRemoteId: "M1", attachmentRemoteId: "A1" })).toString()).toBe("hello");
  });
});
