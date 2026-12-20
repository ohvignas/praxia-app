import { describe, expect, it } from "vitest";
import { errorForMissingToken, remoteLegalErrorMessage } from "../../src/legal-remote/client";
import { resolveLegalApiConfig } from "../../src/legal-remote/config";
import { createIpcTokenSource, TOKEN_REPLY, TOKEN_REQUEST, type TokenChannel } from "../../src/legal-remote/ipc-token-source";

const TOKEN = `pla1.k1.${"a".repeat(40)}.${"b".repeat(43)}`;
const NOW = 1_800_000_000_000;

function harness(o: { connected?: boolean } = {}) {
  const sent: Array<{ type: string; id: number }> = [];
  let listener: (m: unknown) => void = () => undefined;
  const channel: TokenChannel = {
    send: (m) => {
      if (o.connected === false) return false;
      sent.push(m as { type: string; id: number });
      return true;
    },
    onMessage: (l) => {
      listener = l;
    },
  };
  let now = NOW;
  const source = createIpcTokenSource({ channel, now: () => now, timeoutMs: 20, refusalTtlMs: 60_000 });
  return { source, sent, reply: (m: unknown) => listener(m), advance: (ms: number) => (now += ms), nowSec: () => Math.floor(now / 1000) };
}
const tick = () => new Promise<void>((r) => setImmediate(r));

describe("createIpcTokenSource", () => {
  it("asks the main process on demand, once, and caches the token until one minute before expiry", async () => {
    const h = harness();
    expect(h.sent).toHaveLength(0); // rien n'est demandé tant qu'aucune recherche ne le réclame
    const first = h.source.get();
    const second = h.source.get();
    await tick();
    expect(h.sent).toEqual([{ type: TOKEN_REQUEST, id: 1 }]);
    h.reply({ type: TOKEN_REPLY, id: 1, token: TOKEN, expiresAt: h.nowSec() + 900 });
    expect(await first).toBe(TOKEN);
    expect(await second).toBe(TOKEN);
    h.advance(839_000);
    expect(await h.source.get()).toBe(TOKEN);
    expect(h.sent).toHaveLength(1);
    h.advance(2_000); // moins d'une minute avant l'échéance : nouvelle demande
    const again = h.source.get();
    await tick();
    expect(h.sent).toHaveLength(2);
    h.reply({ type: TOKEN_REPLY, id: 2, token: TOKEN, expiresAt: h.nowSec() + 900 });
    expect(await again).toBe(TOKEN);
  });

  it("invalidate drops the token and the next get asks again", async () => {
    const h = harness();
    const p = h.source.get();
    await tick();
    h.reply({ type: TOKEN_REPLY, id: 1, token: TOKEN, expiresAt: h.nowSec() + 900 });
    await p;
    h.source.invalidate();
    void h.source.get();
    await tick();
    expect(h.sent).toHaveLength(2);
  });

  it("ignores unsolicited, mismatched and malformed replies", async () => {
    const h = harness();
    h.reply({ type: TOKEN_REPLY, id: 1, token: TOKEN, expiresAt: h.nowSec() + 900 }); // non sollicité
    const p = h.source.get();
    await tick();
    h.reply({ type: TOKEN_REPLY, id: 99, token: TOKEN, expiresAt: h.nowSec() + 900 }); // autre demande
    h.reply({ type: "autre", id: 1, token: TOKEN, expiresAt: h.nowSec() + 900 });
    h.reply({ type: TOKEN_REPLY, id: 1, token: "pas-un-jeton", expiresAt: h.nowSec() + 900 });
    h.reply({ type: TOKEN_REPLY, id: 1, token: TOKEN, expiresAt: h.nowSec() + 3600 }); // échéance trop lointaine
    h.reply({ type: TOKEN_REPLY, id: 1, token: TOKEN, expiresAt: h.nowSec() - 5 }); // déjà expiré
    h.reply({ type: TOKEN_REPLY, id: 1, refused: "raison inventée" });
    h.reply("texte");
    h.reply(null);
    // Aucune réponse valable : la demande expire, sans jeton.
    expect(await p).toBeNull();
    expect(h.source.refusal()).toBe("portal_unreachable");
  });

  it("keeps a refusal for a minute without asking the portal again, then asks again", async () => {
    const h = harness();
    const p = h.source.get();
    await tick();
    h.reply({ type: TOKEN_REPLY, id: 1, refused: "plan_free" });
    expect(await p).toBeNull();
    expect(h.source.refusal()).toBe("plan_free");
    expect(await h.source.get()).toBeNull();
    expect(h.sent).toHaveLength(1);
    h.advance(60_000);
    expect(h.source.refusal()).toBeNull();
    void h.source.get();
    await tick();
    expect(h.sent).toHaveLength(2);
  });

  it("keeps the free-plan refusal as is (never turned into « résilié »)", async () => {
    const h = harness();
    const p = h.source.get();
    await tick();
    h.reply({ type: TOKEN_REPLY, id: 1, refused: "plan_free" });
    expect(await p).toBeNull();
    expect(h.source.refusal()).toBe("plan_free");
  });

  it("a closed channel gives no token and never throws", async () => {
    const h = harness({ connected: false });
    expect(await h.source.get()).toBeNull();
    expect(h.source.refusal()).toBe("portal_unreachable");
  });
});

describe("ready() — l'outil est-il proposé, sans jamais appeler le portail", () => {
  function make(licensed: boolean) {
    const sent: unknown[] = [];
    let listener: (m: unknown) => void = () => undefined;
    let now = NOW;
    const source = createIpcTokenSource({
      channel: { send: (m) => sent.push(m) > 0, onMessage: (l) => void (listener = l) },
      now: () => now,
      timeoutMs: 20,
      licensed: () => licensed,
    });
    return { source, sent, reply: (m: unknown) => listener(m), advance: (ms: number) => (now += ms), nowSec: () => Math.floor(now / 1000) };
  }

  it("asking whether the tool is available never sends a token request", () => {
    const licensed = make(true);
    const free = make(false);
    for (let i = 0; i < 20; i++) {
      expect(licensed.source.ready()).toBe(true);
      expect(free.source.ready()).toBe(false);
    }
    expect(licensed.sent).toHaveLength(0);
    expect(free.sent).toHaveLength(0);
  });

  it("stays available to explain a refusal, but not when the portal says there is no license", async () => {
    const h = make(true);
    let p = h.source.get();
    await tick();
    h.reply({ type: TOKEN_REPLY, id: 1, refused: "plan_free" });
    await p;
    expect(h.source.ready()).toBe(true);
    h.advance(60_000);
    p = h.source.get();
    await tick();
    h.reply({ type: TOKEN_REPLY, id: 2, refused: "no_license" });
    await p;
    expect(h.source.ready()).toBe(false);
  });
});

describe("resolveLegalApiConfig — app construite", () => {
  it("with the IPC source forced, the plain-text token of the environment is never used", () => {
    const cfg = resolveLegalApiConfig({ PRAXIA_LEGAL_API_TOKEN_SOURCE: "ipc", PRAXIA_LEGAL_API_TOKEN: "jeton-en-clair-de-l-environnement" });
    // La source de fichier ou d'environnement n'a pas de `ready` : sa présence prouve que ce n'est pas elle. Aucun
    // `get()` ici : il enverrait une demande sur le canal IPC du lanceur de tests.
    expect(typeof cfg?.token.ready).toBe("function");
    expect(cfg?.token.ready?.()).toBe(false); // aucune licence connue : l'outil n'est pas proposé
  });

  it("without it (development), the environment token is still read", async () => {
    const cfg = resolveLegalApiConfig({ PRAXIA_LEGAL_API_TOKEN: "jeton-de-developpement" });
    expect(await cfg?.token.get()).toBe("jeton-de-developpement");
  });
});

describe("errorForMissingToken", () => {
  it("turns each refusal into the error the lawyer-facing message is built from", () => {
    expect(errorForMissingToken("plan_free")).toBe("plan_free");
    // Plus émis par le portail : un motif inconnu ne donne plus de message « paiement en retard ».
    expect(errorForMissingToken("payment_overdue")).toBe("disabled");
    expect(errorForMissingToken("rate_limited")).toBe("rate_limited");
    expect(errorForMissingToken("license_invalid")).toBe("unauthorized");
    expect(errorForMissingToken("portal_unreachable")).toBe("unreachable");
    expect(errorForMissingToken("no_license")).toBe("disabled");
    expect(errorForMissingToken(null)).toBe("disabled");
    expect(errorForMissingToken("autre chose")).toBe("disabled");
  });

  it("the free-plan message is clear and exposes nothing else", () => {
    const canceled = remoteLegalErrorMessage("plan_free");
    expect(canceled).toContain("offre gratuite");
    expect(canceled).not.toContain("résilié");
    expect(canceled).not.toMatch(/pla1|jeton|token|402|sub_/i);
  });
});
