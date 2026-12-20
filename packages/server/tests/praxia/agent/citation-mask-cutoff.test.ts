import { describe, it, expect } from "vitest";
import type { UIMessageChunk } from "ai";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";

/**
 * Flux coupé en plein milieu : ce qui sort du serveur ne contient jamais la valeur brute.
 * Le tampon est vidé masqué (abort, erreur, fin de flux) ou jeté (erreur amont, annulation client).
 */
const RAW = /10 ?%|20 ?%|Constant|1980|1331|12 mois/;
const everything = (out: UIMessageChunk[]) => JSON.stringify(out);
const text = (out: UIMessageChunk[]) => out.map((c) => (c.type === "text-delta" ? c.delta : "")).join("");

const START: UIMessageChunk[] = [{ type: "text-start", id: "t" }];
// Le dernier delta laisse un fragment candidat en tampon (valeur non encore tranchée).
const PARTIAL = [
  { type: "text-delta", id: "t", delta: "La majoration est de 10 " },
  { type: "text-delta", id: "t", delta: "% puis 2" },
] as UIMessageChunk[];

async function drain(input: ReadableStream<UIMessageChunk>): Promise<{ out: UIMessageChunk[]; error?: unknown }> {
  const out: UIMessageChunk[] = [];
  const reader = input.pipeThrough(createCitationMaskTransform({ question: "Quelle majoration ?" })).getReader();
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) return { out };
      out.push(r.value);
    }
  } catch (error) {
    return { out, error };
  }
}
const streamOf = (chunks: UIMessageChunk[], end: "close" | "error" = "close") =>
  new ReadableStream<UIMessageChunk>({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      if (end === "close") c.close();
      else c.error(new Error("modèle injoignable"));
    },
  });

describe("citation-mask : flux interrompu", () => {
  it("chunk abort avec un fragment en tampon : vidé masqué, jamais en clair", async () => {
    const { out } = await drain(streamOf([...START, ...PARTIAL, { type: "abort" }]));
    expect(everything(out)).not.toMatch(RAW);
    expect(text(out)).toContain("[non trouvé dans la bibliothèque]");
  });

  it("chunk error du modèle avec un fragment en tampon : vidé masqué", async () => {
    const { out } = await drain(streamOf([...START, ...PARTIAL, { type: "error", errorText: "boom" }]));
    expect(everything(out)).not.toMatch(RAW);
  });

  it("fin de flux sans text-end ni finish, fragment en tampon : vidé masqué", async () => {
    const { out } = await drain(streamOf([...START, ...PARTIAL]));
    expect(everything(out)).not.toMatch(RAW);
    expect(text(out)).toContain("[non trouvé dans la bibliothèque]");
  });

  it("erreur du flux amont (exception) : le tampon est jeté, rien en clair", async () => {
    const { out, error } = await drain(streamOf([...START, ...PARTIAL], "error"));
    expect(error).toBeInstanceOf(Error);
    expect(everything(out)).not.toMatch(RAW);
  });

  it("annulation client (abort HTTP) : le tampon est jeté, rien n'est émis après", async () => {
    const emitted: UIMessageChunk[] = [];
    const t = new TransformStream<UIMessageChunk, UIMessageChunk>();
    const writer = t.writable.getWriter();
    const reader = t.readable.pipeThrough(createCitationMaskTransform({ question: "" })).getReader();
    writer.write(START[0] as UIMessageChunk).catch(() => {});
    writer.write(PARTIAL[0] as UIMessageChunk).catch(() => {});
    writer.write(PARTIAL[1] as UIMessageChunk).catch(() => {});
    const first = await reader.read();
    if (!first.done) emitted.push(first.value);
    await reader.cancel("client parti");
    expect(everything(emitted)).not.toMatch(RAW);
  });

  it("arrêt Constant coupé au milieu du nom puis fin de flux : jamais en clair", async () => {
    const { out } = await drain(
      streamOf([
        ...START,
        { type: "text-delta", id: "t", delta: "Voir l'arrêt Cons" },
        { type: "text-delta", id: "t", delta: "tant, Cass. soc. 22 avr. 19" },
      ]),
    );
    expect(everything(out)).not.toMatch(RAW);
  });
});
