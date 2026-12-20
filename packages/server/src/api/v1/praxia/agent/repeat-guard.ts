export const REPEAT_ABORT_MESSAGE = "Réponse interrompue : le modèle se répétait.";

/** Fenêtre d'analyse : seuls les derniers caractères comptent. */
const WINDOW_CHARS = 2000;
/** Une unité répétée doit contenir au moins ce nombre de caractères alphanumériques. */
const MIN_ALNUM = 10;

function alnumCount(s: string): number {
  return (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

export function appendAndShouldAbort(previous: string, delta: string): {
  text: string;
  abort: boolean;
} {
  const text = previous + delta;
  return { text, abort: detectRepeatedParagraph(text) };
}

/** True if the same paragraph (≥ 40 chars) appears 3 times in a row. */
export function detectRepeatedParagraph(text: string): boolean {
  if (detectRepeatedBlocks(text)) return true;
  return detectRepeatedWindow(text);
}

function detectRepeatedBlocks(text: string): boolean {
  const parts = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  let streak = 1;
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i]!;
    const b = parts[i - 1]!;
    if (a.length >= 40 && a === b && alnumCount(a) >= MIN_ALNUM) {
      streak += 1;
      if (streak >= 3) return true;
    } else {
      streak = 1;
    }
  }
  return false;
}

/** Same ≥ 80-char window glued 3 times (no blank lines). */
export function detectRepeatedWindow(full: string, minLen = 80, times = 3): boolean {
  const text = full.length > WINDOW_CHARS ? full.slice(-WINDOW_CHARS) : full;
  const n = text.length;
  const maxL = Math.floor(n / times);
  for (let L = minLen; L <= maxL; L++) {
    const start = n - times * L;
    const unit = text.slice(start, start + L);
    let ok = true;
    for (let t = 1; t < times; t++) {
      if (text.slice(start + t * L, start + (t + 1) * L) !== unit) {
        ok = false;
        break;
      }
    }
    if (ok && alnumCount(unit) >= MIN_ALNUM) return true;
  }
  return false;
}

/**
 * Transform du flux UI : remet l'accumulateur à zéro à chaque `start-step`, et
 * si le modèle boucle, appelle `onAbort` puis émet un message texte à l'utilisateur
 * (les text-delta suivants sont écartés).
 */
export function createRepeatGuardTransform(
  onAbort: () => void,
): TransformStream<{ type: string; [k: string]: unknown }, { type: string; [k: string]: unknown }> {
  let acc = "";
  let tripped = false;
  return new TransformStream({
    transform(chunk, controller) {
      if (chunk.type === "start-step") {
        acc = "";
      } else if (chunk.type === "text-delta" && typeof chunk.delta === "string") {
        if (tripped) return;
        const next = appendAndShouldAbort(acc, chunk.delta);
        acc = next.text;
        controller.enqueue(chunk);
        if (next.abort) {
          tripped = true;
          onAbort();
          controller.enqueue({ type: "text-start", id: "repeat-guard" });
          controller.enqueue({ type: "text-delta", id: "repeat-guard", delta: REPEAT_ABORT_MESSAGE });
          controller.enqueue({ type: "text-end", id: "repeat-guard" });
        }
        return;
      }
      controller.enqueue(chunk);
    },
  });
}
