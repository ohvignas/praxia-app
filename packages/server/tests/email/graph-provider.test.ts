import { describe, it, expect } from "vitest";
import { GraphProvider, mapGraphFolderRole, ReauthRequiredError } from "../../src/email/graph-provider.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const auth = { accessToken: "tok", refreshToken: "rtok", expiresAt: 4102444800000 };

describe("GraphProvider", () => {
  it("mapGraphFolderRole mappe les wellKnownName", () => {
    expect(mapGraphFolderRole("inbox")).toBe("inbox");
    expect(mapGraphFolderRole("sentitems")).toBe("sent");
    expect(mapGraphFolderRole("drafts")).toBe("drafts");
    expect(mapGraphFolderRole("archive")).toBe("archive");
    expect(mapGraphFolderRole("somethingelse")).toBe("custom");
    expect(mapGraphFolderRole(undefined)).toBe("custom");
  });

  it("mapGraphFolderRole retombe sur displayName quand wellKnownName absent (MSA perso)", () => {
    expect(mapGraphFolderRole(undefined, "Inbox")).toBe("inbox");
    expect(mapGraphFolderRole(undefined, "Sent Items")).toBe("sent");
    expect(mapGraphFolderRole(undefined, "Drafts")).toBe("drafts");
    expect(mapGraphFolderRole(undefined, "Archive")).toBe("archive");
    expect(mapGraphFolderRole(undefined, "Conversation History")).toBe("custom");
  });

  it("listFolders mappe la réponse Graph", async () => {
    const fetchImpl = () => Promise.resolve(jsonResponse({ value: [{ id: "AAA", displayName: "Boîte de réception", wellKnownName: "inbox", unreadItemCount: 3 }] }));
    const p = new GraphProvider(auth, { fetchImpl });
    const folders = await p.listFolders();
    expect(folders).toEqual([{ remote_id: "AAA", name: "Boîte de réception", role: "inbox", unread_count: 3 }]);
  });

  it("getMessages sanitise le HTML et mappe from/to", async () => {
    const fetchImpl = () => Promise.resolve(jsonResponse({
      id: "M1",
      from: { emailAddress: { name: "Me Berger", address: "a@x.fr" } },
      toRecipients: [{ emailAddress: { address: "h@b.fr" } }],
      ccRecipients: [],
      receivedDateTime: "2026-05-30T10:14:00Z",
      isRead: false,
      body: { contentType: "html", content: "<p>Bonjour</p><script>alert(1)</script>" },
    }));
    const p = new GraphProvider(auth, { fetchImpl });
    const msgs = await p.getMessages({ threadRemoteId: "M1" });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.from_addr).toBe("a@x.fr");
    expect(msgs[0]?.to_addrs).toEqual(["h@b.fr"]);
    expect(msgs[0]?.body_html ?? "").not.toContain("script");
  });

  it("getMessages liste les métadonnées des pièces jointes quand hasAttachments", async () => {
    const urls: string[] = [];
    const fetchImpl = ((url: string) => {
      urls.push(String(url));
      if (String(url).includes("/attachments")) {
        return Promise.resolve(jsonResponse({ value: [{ id: "AID1", name: "PV.pdf", contentType: "application/pdf", size: 12345 }] }));
      }
      return Promise.resolve(jsonResponse({
        id: "M1",
        from: { emailAddress: { address: "a@x.fr" } },
        receivedDateTime: "2026-05-30T10:14:00Z",
        isRead: true,
        hasAttachments: true,
        body: { contentType: "text", content: "hi" },
      }));
    }) as unknown as typeof fetch;
    const p = new GraphProvider(auth, { fetchImpl });
    const msgs = await p.getMessages({ threadRemoteId: "M1" });
    expect(msgs[0]!.attachments).toEqual([
      { remote_id: "AID1", filename: "PV.pdf", mime: "application/pdf", size: 12345, content: null },
    ]);
    expect(urls.some((u) => u.includes("/me/messages/M1/attachments"))).toBe(true);
  });

  it("getMessages n'appelle pas /attachments quand hasAttachments est false", async () => {
    const urls: string[] = [];
    const fetchImpl = ((url: string) => {
      urls.push(String(url));
      return Promise.resolve(jsonResponse({
        id: "M1", isRead: true, hasAttachments: false, body: { contentType: "text", content: "hi" },
      }));
    }) as unknown as typeof fetch;
    const p = new GraphProvider(auth, { fetchImpl });
    const msgs = await p.getMessages({ threadRemoteId: "M1" });
    expect(msgs[0]!.attachments).toEqual([]);
    expect(urls.some((u) => u.includes("/attachments"))).toBe(false);
  });

  it("fetchAttachment télécharge et décode le base64 (contentBytes)", async () => {
    const urls: string[] = [];
    const fetchImpl = ((url: string) => {
      urls.push(String(url));
      return Promise.resolve(jsonResponse({ id: "AID1", contentBytes: Buffer.from("hello").toString("base64") }));
    }) as unknown as typeof fetch;
    const p = new GraphProvider(auth, { fetchImpl });
    const buf = await p.fetchAttachment({ messageRemoteId: "M1", attachmentRemoteId: "AID1" });
    expect(buf.toString()).toBe("hello");
    expect(urls[0]).toContain("/me/messages/M1/attachments/AID1");
  });

  it("fetchAttachment sans contentBytes → erreur explicite", async () => {
    const fetchImpl = (() => Promise.resolve(jsonResponse({ id: "AID1" }))) as unknown as typeof fetch;
    const p = new GraphProvider(auth, { fetchImpl });
    await expect(p.fetchAttachment({ messageRemoteId: "M1", attachmentRemoteId: "AID1" })).rejects.toThrow(/sans contenu/);
  });

  it("401 → ReauthRequiredError", async () => {
    const fetchImpl = () => Promise.resolve(new Response("", { status: 401 }));
    const p = new GraphProvider(auth, { fetchImpl });
    await expect(p.listFolders()).rejects.toBeInstanceOf(ReauthRequiredError);
  });

  it("ensureFreshToken refresh quand expiré, met à jour currentAuthBlob", async () => {
    let calls = 0;
    const fetchImpl = ((url: string) => {
      calls++;
      if (String(url).includes("/token")) {
        return Promise.resolve(new Response(JSON.stringify({ access_token: "NEW", refresh_token: "NEWRT", expires_in: 3600 }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      return Promise.resolve(new Response(JSON.stringify({ value: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }) as unknown as typeof fetch;
    const p = new GraphProvider({ accessToken: "old", refreshToken: "rt", expiresAt: 0 }, { clientId: "c", fetchImpl, now: () => 1000 });
    await p.listFolders();
    const blob = JSON.parse(p.currentAuthBlob()) as { accessToken: string; refreshToken: string };
    expect(blob.accessToken).toBe("NEW");
    expect(blob.refreshToken).toBe("NEWRT");
    expect(calls).toBe(2); // token refresh + listFolders
  });

  it("refreshAccessToken sans clientId → ReauthRequiredError", async () => {
    const p = new GraphProvider({ accessToken: "old", refreshToken: "rt", expiresAt: 0 }, {});
    await expect(p.refreshAccessToken()).rejects.toBeInstanceOf(ReauthRequiredError);
  });

  it("getMessages retourne attachments:[] si /attachments échoue (résilience sync)", async () => {
    const fetchImpl = ((url: string) => {
      if (String(url).includes("/attachments")) {
        return Promise.reject(new Error("réseau instable"));
      }
      return Promise.resolve(jsonResponse({
        id: "M1",
        from: { emailAddress: { address: "a@x.fr" } },
        receivedDateTime: "2026-05-30T10:14:00Z",
        isRead: true,
        hasAttachments: true,
        body: { contentType: "text", content: "hi" },
      }));
    }) as unknown as typeof fetch;
    const p = new GraphProvider(auth, { fetchImpl });
    const msgs = await p.getMessages({ threadRemoteId: "M1" });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.attachments).toEqual([]);
    expect(msgs[0]!.from_addr).toBe("a@x.fr");
  });

  it("ne refresh PAS si le token est valide", async () => {
    let tokenCalls = 0;
    const fetchImpl = ((url: string) => {
      if (String(url).includes("/token")) tokenCalls++;
      return Promise.resolve(new Response(JSON.stringify({ value: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }) as unknown as typeof fetch;
    const p = new GraphProvider({ accessToken: "ok", refreshToken: "rt", expiresAt: 4102444800000 }, { clientId: "c", fetchImpl, now: () => 1000 });
    await p.listFolders();
    expect(tokenCalls).toBe(0);
  });
});
