import { describe, it, expect } from "vitest";
import { makeProvider } from "../../src/email/factory.js";

describe("makeProvider", () => {
  it("crée un ImapProvider pour provider=imap", () => {
    const p = makeProvider("imap", JSON.stringify({ host: "imap.b.fr", port: 993, secure: true, user: "h@b.fr", pass: "x", smtpHost: "smtp.b.fr", smtpPort: 465 }));
    expect(p).toBeTruthy();
    expect(typeof p.listFolders).toBe("function");
  });
  it("crée un GraphProvider pour provider=microsoft", () => {
    const p = makeProvider("microsoft", JSON.stringify({ accessToken: "a", refreshToken: "r", expiresAt: 0 }));
    expect(typeof p.listFolders).toBe("function");
  });
  it("crée un GmailProvider pour provider=gmail", () => {
    expect(typeof makeProvider("gmail", JSON.stringify({ accessToken: "a", refreshToken: "r", expiresAt: 0 })).listFolders).toBe("function");
  });
});
