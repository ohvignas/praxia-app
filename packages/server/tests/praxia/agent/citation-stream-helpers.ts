import type { UIMessageChunk } from "ai";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";

export type Kind = "text" | "reasoning";

export const c = (x: object) => x as unknown as UIMessageChunk;

/** Découpe en blocs de `n` caractères. */
// eslint-disable-next-line security/detect-non-literal-regexp
export const bySize = (s: string, n: number): string[] => s.match(new RegExp(`[\\s\\S]{1,${n}}`, "g")) ?? [];
export const byWord = (s: string): string[] => s.match(/\S+\s*/g) ?? [];
/** Découpages de référence : 1 caractère, 3, 7, mot par mot, bloc unique. */
export const splits = (s: string): string[][] => [bySize(s, 1), bySize(s, 3), bySize(s, 7), byWord(s), [s]];

export const partChunks = (kind: Kind, pieces: string[], id = "p"): UIMessageChunk[] => [
  c({ type: `${kind}-start`, id }),
  ...pieces.map((delta) => c({ type: `${kind}-delta`, id, delta })),
  c({ type: `${kind}-end`, id }),
  c({ type: "finish" }),
];

export async function runStream(
  chunks: UIMessageChunk[],
  opts: Partial<Parameters<typeof createCitationMaskTransform>[0]> = {},
): Promise<UIMessageChunk[]> {
  const input = new ReadableStream<UIMessageChunk>({
    start(ctrl) {
      for (const ch of chunks) ctrl.enqueue(ch);
      ctrl.close();
    },
  });
  const out: UIMessageChunk[] = [];
  const reader = input.pipeThrough(createCitationMaskTransform({ question: "", ...opts })).getReader();
  for (;;) {
    const r = await reader.read();
    if (r.done) return out;
    out.push(r.value);
  }
}

export const joined = (out: UIMessageChunk[], kind: Kind): string =>
  out.map((x) => (x.type === `${kind}-delta` ? (x as unknown as { delta: string }).delta : "")).join("");
