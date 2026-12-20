import { describe, it, expect } from "vitest";
import { GmailProvider, mapGmailLabelRole, decodeBase64Url, extractGmailBody } from "../../src/email/gmail-provider.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
const auth = { accessToken: "tok", refreshToken: "rt", expiresAt: 4102444800000 };

describe("GmailProvider", () => {
  it("mapGmailLabelRole mappe les labels système", () => {
    expect(mapGmailLabelRole("INBOX")).toBe("inbox");
    expect(mapGmailLabelRole("SENT")).toBe("sent");
    expect(mapGmailLabelRole("DRAFT")).toBe("drafts");
    expect(mapGmailLabelRole("IMPORTANT")).toBe("important");
    expect(mapGmailLabelRole("CATEGORY_PERSONAL")).toBe("custom");
  });
  it("decodeBase64Url décode l'encodage URL-safe Gmail", () => {
    const raw = Buffer.from("<p>Bonjour</p>").toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
    expect(decodeBase64Url(raw)).toBe("<p>Bonjour</p>");
  });
  it("extractGmailBody extrait le HTML d'un payload multipart et le sanitise", () => {
    const html = "<p>Bonjour</p><script>alert(1)</script>";
    const data = Buffer.from(html).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
    const payload = { mimeType: "multipart/alternative", parts: [ { mimeType: "text/plain", body: { data: Buffer.from("Bonjour").toString("base64url") } }, { mimeType: "text/html", body: { data } } ] };
    const out = extractGmailBody(payload);
    expect(out.html ?? "").not.toContain("script");
    expect(out.html ?? "").toContain("Bonjour");
    expect(out.text).toBe("Bonjour");
  });
  it("listFolders mappe les labels Gmail", async () => {
    const fetchImpl = (() => Promise.resolve(jsonResponse({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }, { id: "Label_1", name: "Clients", type: "user" }] }))) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    const folders = await p.listFolders();
    expect(folders.find((f) => f.remote_id === "INBOX")?.role).toBe("inbox");
    expect(folders.find((f) => f.remote_id === "Label_1")?.role).toBe("custom");
  });
  it("listThreads enrichit sujet/snippet/date/unread via metadata (plus de placeholder)", async () => {
    const fetchImpl = ((url: string) => {
      if (url.includes("/messages?labelIds=")) {
        return Promise.resolve(jsonResponse({ messages: [{ id: "M1" }, { id: "M2" }] }));
      }
      const id = url.includes("/M1") ? "M1" : "M2";
      return Promise.resolve(jsonResponse({
        id,
        snippet: `extrait ${id}`,
        labelIds: id === "M1" ? ["INBOX", "UNREAD"] : ["INBOX"],
        payload: {
          headers: [
            { name: "Subject", value: `Sujet ${id}` },
            { name: "From", value: "Client <c@x.fr>" },
            { name: "Date", value: "Sat, 31 May 2026 12:05:00 +0200" },
          ],
        },
      }));
    }) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    const threads = await p.listThreads({ folderRemoteId: "INBOX", cursor: null });
    expect(threads).toHaveLength(2);
    expect(threads[0]?.subject).toBe("Sujet M1");
    expect(threads[0]?.snippet).toBe("extrait M1");
    expect(threads[0]?.unread).toBe(true);
    expect(threads[1]?.unread).toBe(false);
    expect(threads.some((t) => t.subject === "(chargement)")).toBe(false);
  });

  it("listThreads normalise la date RFC822 en ISO 8601 (tri lexical SQLite correct)", async () => {
    const RFC822_DATE = "Tue, 9 Jun 2026 17:11:24 +0200";
    const fetchImpl = ((url: string) => {
      if (url.includes("/messages?labelIds=")) {
        return Promise.resolve(jsonResponse({ messages: [{ id: "MISO" }] }));
      }
      return Promise.resolve(jsonResponse({
        id: "MISO",
        snippet: "test iso",
        labelIds: ["INBOX"],
        internalDate: "1749484284000",
        payload: {
          headers: [
            { name: "Subject", value: "Test ISO" },
            { name: "From", value: "a@b.fr" },
            { name: "Date", value: RFC822_DATE },
          ],
        },
      }));
    }) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    const threads = await p.listThreads({ folderRemoteId: "INBOX", cursor: null });
    expect(threads[0]!.last_message_at).toBe(new Date(RFC822_DATE).toISOString());
  });

  it("getMessages normalise la date RFC822 en ISO 8601", async () => {
    const RFC822_DATE = "Tue, 9 Jun 2026 17:11:24 +0200";
    const htmlData = Buffer.from("<p>test</p>").toString("base64url");
    const fetchImpl = (() =>
      Promise.resolve(jsonResponse({
        id: "MISO",
        labelIds: ["INBOX"],
        payload: {
          mimeType: "text/html",
          body: { data: htmlData },
          headers: [
            { name: "From", value: "a@b.fr" },
            { name: "To", value: "c@d.fr" },
            { name: "Date", value: RFC822_DATE },
          ],
        },
      }))
    ) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    const messages = await p.getMessages({ threadRemoteId: "MISO" });
    expect(messages[0]!.date).toBe(new Date(RFC822_DATE).toISOString());
  });

  it("401 → ReauthRequiredError", async () => {
    const fetchImpl = (() => Promise.resolve(new Response("", { status: 401 }))) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    await expect(p.listFolders()).rejects.toThrow();
  });

  it("refresh sans client_secret (client Desktop/PKCE) : ne jette pas, et n'envoie pas de client_secret", async () => {
    let refreshBody = "";
    const expired = { accessToken: "old", refreshToken: "rt", expiresAt: 0 };
    const fetchImpl = ((url: string, init?: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token") {
        refreshBody = typeof init?.body === "string" ? init.body : "";
        return Promise.resolve(jsonResponse({ access_token: "new", expires_in: 3600 }));
      }
      return Promise.resolve(jsonResponse({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }] }));
    }) as typeof fetch;
    const p = new GmailProvider(expired, { fetchImpl, clientId: "desktop-id.apps.googleusercontent.com" });
    await p.listFolders();
    expect(refreshBody).toContain("client_id=desktop-id");
    expect(refreshBody).not.toContain("client_secret");
  });

  it("refresh avec client_secret (client Web) : envoie bien le client_secret", async () => {
    let refreshBody = "";
    const expired = { accessToken: "old", refreshToken: "rt", expiresAt: 0 };
    const fetchImpl = ((url: string, init?: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token") {
        refreshBody = typeof init?.body === "string" ? init.body : "";
        return Promise.resolve(jsonResponse({ access_token: "new", expires_in: 3600 }));
      }
      return Promise.resolve(jsonResponse({ labels: [] }));
    }) as typeof fetch;
    const p = new GmailProvider(expired, { fetchImpl, clientId: "web-id", clientSecret: "GOCSPX-xxx" });
    await p.listFolders();
    expect(refreshBody).toContain("client_secret=GOCSPX-xxx");
  });

  it("getMessages expose les métadonnées des pièces jointes depuis payload.parts", async () => {
    const fetchImpl = (() =>
      Promise.resolve(jsonResponse({
        id: "M1",
        labelIds: ["INBOX"],
        payload: {
          mimeType: "multipart/mixed",
          headers: [
            { name: "From", value: "a@x.fr" },
            { name: "Date", value: "Sat, 30 May 2026 10:14:00 +0200" },
          ],
          parts: [
            { mimeType: "text/plain", filename: "", body: { data: Buffer.from("Bonjour").toString("base64url") } },
            { mimeType: "application/pdf", filename: "PV.pdf", body: { attachmentId: "AID1", size: 12345 } },
          ],
        },
      }))
    ) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    const msgs = await p.getMessages({ threadRemoteId: "M1" });
    expect(msgs[0]!.attachments).toEqual([
      { remote_id: "AID1", filename: "PV.pdf", mime: "application/pdf", size: 12345, content: null },
    ]);
  });

  it("fetchAttachment télécharge et décode le base64url", async () => {
    const urls: string[] = [];
    const fetchImpl = ((url: string) => {
      urls.push(String(url));
      return Promise.resolve(jsonResponse({ data: Buffer.from("hello").toString("base64url"), size: 5 }));
    }) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    const buf = await p.fetchAttachment({ messageRemoteId: "M1", attachmentRemoteId: "AID1" });
    expect(buf.toString()).toBe("hello");
    expect(urls[0]).toContain("/users/me/messages/M1/attachments/AID1");
  });

  it("fetchAttachment sans data → erreur explicite", async () => {
    const fetchImpl = (() => Promise.resolve(jsonResponse({}))) as typeof fetch;
    const p = new GmailProvider(auth, { fetchImpl });
    await expect(p.fetchAttachment({ messageRemoteId: "M1", attachmentRemoteId: "AID1" })).rejects.toThrow(/vide/);
  });
});
