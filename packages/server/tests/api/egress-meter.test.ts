import { describe, expect, it, vi } from "vitest";

import { meteredFetch, whenSent } from "../../src/api/v1/egress-meter.js";

const ok = () => Promise.resolve(new Response("{}"));

describe("egress-meter : un envoi est noté quand la requête part, pas à l'appel", () => {
  it("requête partie après des attentes : notée auprès de l'appel en cours", async () => {
    const mark = vi.fn();
    const send = meteredFetch(ok);
    await whenSent(mark, async () => {
      await new Promise((r) => setTimeout(r, 5));
      await send("https://legal.test/search");
    });
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it("refus avant l'envoi : rien n'est noté", async () => {
    const mark = vi.fn();
    await expect(whenSent(mark, () => Promise.reject(new Error("refusé")))).rejects.toThrow("refusé");
    expect(mark).not.toHaveBeenCalled();
  });

  it("signal déjà arrêté ou sonde /health : rien n'est noté", async () => {
    const mark = vi.fn();
    const controller = new AbortController();
    controller.abort();
    const send = meteredFetch(ok);
    await whenSent(mark, async () => {
      await send("https://legal.test/search", { signal: controller.signal });
      await send("https://legal.test/health");
    });
    expect(mark).not.toHaveBeenCalled();
  });

  it("deux appels simultanés : chacun ne note que ses propres requêtes", async () => {
    const a = vi.fn();
    const b = vi.fn();
    const send = meteredFetch(ok);
    await Promise.all([
      whenSent(a, async () => {
        await new Promise((r) => setTimeout(r, 5));
        await send("https://legal.test/search");
      }),
      whenSent(b, () => Promise.resolve()),
    ]);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });
});
