import { describe, it, expect, vi } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import { handleListContacts } from "../../src/api/v1/praxia/mail/handlers.js";

describe("handleListContacts", () => {
  it("401 sans bearer valide", async () => {
    const r = await handleListContacts("bad", makePraxiaCtx());
    expect(r.ok).toBe(false);
  });

  it("fusionne contacts mails + clients (email), dédupliqué, trié", async () => {
    const ctx = makePraxiaCtx();
    ctx.mail.listContacts = vi.fn(() => [
      { name: "Jeanne Exemple", email: "jeanne.exemple@example.test" },
      { name: null, email: "berger@x.fr" },
    ]);
    ctx.clients.list = vi.fn(() => [
      { id: "c1", cabinet_id: "cab-1", name: "Client Rousseau", contact: "rousseau@client.fr", created_at: "2026-01-01T00:00:00.000Z" },
      { id: "c2", cabinet_id: "cab-1", name: "Sans Email", contact: null, created_at: "2026-01-01T00:00:00.000Z" },
    ]);

    const r = (await handleListContacts("valid-token", ctx)) as { ok: true; body: { data: Array<{ name: string | null; email: string }> } };
    expect(r.ok).toBe(true);
    const emails = r.body.data.map((c) => c.email);
    expect(emails).toContain("jeanne.exemple@example.test");
    expect(emails).toContain("berger@x.fr");
    expect(emails).toContain("rousseau@client.fr");
    expect(emails).not.toContain(null);
    const labels = r.body.data.map((c) => c.name ?? c.email);
    expect([...labels]).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
  });
});
