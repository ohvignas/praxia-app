import { describe, it, expect, vi } from "vitest";
import { ImapProvider, mapMailboxRole } from "../../src/email/imap-provider.js";
import type { ImapConfig } from "../../src/email/imap-provider.js";

// Source MIME brute (parsée par le vrai mailparser) : corps texte + 1 PJ PDF "hello".
const imapState = vi.hoisted(() => ({ source: undefined as Buffer | undefined }));

vi.mock("imapflow", () => ({
  ImapFlow: class {
    connect(): Promise<void> { return Promise.resolve(); }
    logout(): Promise<void> { return Promise.resolve(); }
    getMailboxLock(): Promise<{ release: () => void }> { return Promise.resolve({ release: () => {} }); }
    fetchOne(): Promise<{ uid: number; source: Buffer | undefined; flags: Set<string> }> {
      return Promise.resolve({ uid: 42, source: imapState.source, flags: new Set<string>() });
    }
  },
}));

const RAW_WITH_ATTACHMENT = Buffer.from([
  "From: Me Berger <a@x.fr>",
  "To: h@b.fr",
  "Subject: PJ",
  "Date: Sat, 30 May 2026 10:14:00 +0200",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="BOUND"',
  "",
  "--BOUND",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Bonjour",
  "--BOUND",
  'Content-Type: application/pdf; name="PV.pdf"',
  'Content-Disposition: attachment; filename="PV.pdf"',
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from("hello").toString("base64"),
  "--BOUND--",
  "",
].join("\r\n"));

const cfg: ImapConfig = { host: "imap.test", port: 993, secure: true, user: "u", pass: "p", smtpHost: "smtp.test", smtpPort: 465 };

describe("ImapProvider — mapMailboxRole", () => {
  it("mappe les specialUse IMAP vers nos rôles", () => {
    expect(mapMailboxRole("\\Sent")).toBe("sent");
    expect(mapMailboxRole("\\Drafts")).toBe("drafts");
    expect(mapMailboxRole("\\Archive")).toBe("archive");
    expect(mapMailboxRole("\\Important")).toBe("important");
    expect(mapMailboxRole(undefined, "INBOX")).toBe("inbox");
    expect(mapMailboxRole(undefined, "Travail")).toBe("custom");
  });
});

describe("ImapProvider — pièces jointes", () => {
  it("getMessages expose les PJ avec remote_id stable part-{i} et le contenu en main", async () => {
    imapState.source = RAW_WITH_ATTACHMENT;
    const p = new ImapProvider(cfg);
    const msgs = await p.getMessages({ threadRemoteId: "42" });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.attachments).toHaveLength(1);
    const att = msgs[0]!.attachments[0]!;
    expect(att.remote_id).toBe("part-0");
    expect(att.filename).toBe("PV.pdf");
    expect(att.mime).toBe("application/pdf");
    expect(att.size).toBe(5);
    expect(att.content?.toString()).toBe("hello");
  });

  it("fetchAttachment retrouve la part par remote_id et retourne son contenu", async () => {
    imapState.source = RAW_WITH_ATTACHMENT;
    const p = new ImapProvider(cfg);
    const buf = await p.fetchAttachment({ messageRemoteId: "42", attachmentRemoteId: "part-0" });
    expect(buf.toString()).toBe("hello");
  });

  it("fetchAttachment avec remote_id inconnu → erreur explicite", async () => {
    imapState.source = RAW_WITH_ATTACHMENT;
    const p = new ImapProvider(cfg);
    await expect(p.fetchAttachment({ messageRemoteId: "42", attachmentRemoteId: "part-9" })).rejects.toThrow(/introuvable/);
  });
});
