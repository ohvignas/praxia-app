import { describe, it, expect } from "vitest";
import { ImapConnectRequest, MailSendRequest } from "../../src/api/v1/praxia/mail/types.js";

describe("mail Zod", () => {
  it("valide une connexion IMAP correcte", () => {
    const r = ImapConnectRequest.safeParse({ email: "h@b.fr", host: "imap.b.fr", port: 993, secure: true, user: "h@b.fr", pass: "x", smtpHost: "smtp.b.fr", smtpPort: 465 });
    expect(r.success).toBe(true);
  });
  it("rejette un email invalide", () => {
    expect(ImapConnectRequest.safeParse({ email: "nope", host: "x", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }).success).toBe(false);
  });
  it("valide un envoi", () => {
    expect(MailSendRequest.safeParse({ account_id: "a", to: ["x@y.fr"], subject: "s", text: "t" }).success).toBe(true);
  });
  it("rejette un envoi sans destinataire", () => {
    expect(MailSendRequest.safeParse({ account_id: "a", to: [], subject: "s", text: "t" }).success).toBe(false);
  });
});
