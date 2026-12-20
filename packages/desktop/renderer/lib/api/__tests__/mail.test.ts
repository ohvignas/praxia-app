import { describe, it, expect, vi, beforeEach } from "vitest";
import { listMailAccounts, connectImap } from "../mail";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "Content-Type": "application/json" } })));
});

describe("mail api client", () => {
  it("listMailAccounts appelle /v1/mail/accounts", async () => {
    const res = await listMailAccounts();
    expect(res.data).toEqual([]);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/v1/mail/accounts"), expect.any(Object));
  });
  it("connectImap POST le payload", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ id: "a1", provider: "imap", email: "h@b.fr", display_name: null, status: "connected" }), { status: 201, headers: { "Content-Type": "application/json" } }));
    const acc = await connectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 });
    expect(acc.id).toBe("a1");
  });
  it("connectMicrosoft POST les tokens", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ id: "m1", provider: "microsoft", email: "h@b.fr", display_name: null, status: "connected" }), { status: 201, headers: { "Content-Type": "application/json" } }));
    const { connectMicrosoft } = await import("../mail");
    const acc = await connectMicrosoft({ email: "h@b.fr", accessToken: "a", refreshToken: "r", expiresAt: 0 });
    expect(acc.provider).toBe("microsoft");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/v1/mail/accounts/microsoft"), expect.objectContaining({ method: "POST" }));
  });
  it("connectGmail POST les tokens", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ id: "g1", provider: "gmail", email: "h@gmail.com", display_name: null, status: "connected" }), { status: 201, headers: { "Content-Type": "application/json" } }));
    const { connectGmail } = await import("../mail");
    const acc = await connectGmail({ email: "h@gmail.com", accessToken: "a", refreshToken: "r", expiresAt: 0 });
    expect(acc.provider).toBe("gmail");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/v1/mail/accounts/gmail"), expect.objectContaining({ method: "POST" }));
  });
  it("linkThreadToCase POST le case_id", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const { linkThreadToCase } = await import("../mail");
    await linkThreadToCase("t1", "case-1");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/v1/mail/threads/t1/link"), expect.objectContaining({ method: "POST" }));
  });
  it("listThreadsByClient appelle /v1/mail/clients/:id/threads", async () => {
    const { listThreadsByClient } = await import("../mail");
    await listThreadsByClient("cl-1");
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/v1/mail/clients/cl-1/threads"),
      expect.any(Object),
    );
  });
  it("summarizeThread POST l'endpoint summarize", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ summary: "Résumé Alia" }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const { summarizeThread } = await import("../mail");
    const r = await summarizeThread("t1");
    expect(r.summary).toBe("Résumé Alia");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/v1/mail/threads/t1/summarize"), expect.objectContaining({ method: "POST" }));
  });
});
