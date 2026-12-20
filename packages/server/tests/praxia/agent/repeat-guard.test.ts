import { describe, it, expect } from "vitest";
import {
  appendAndShouldAbort,
  detectRepeatedParagraph,
  createRepeatGuardTransform,
  REPEAT_ABORT_MESSAGE,
} from "../../../src/api/v1/praxia/agent/repeat-guard";

const GREET =
  "Bonjour. Je suis Praxia, l'assistant juridique de votre cabinet. Je suis prêt à vous assister dans l'app Praxia. Comment puis-je vous aider aujourd'hui ?";

describe("detectRepeatedParagraph", () => {
  it("is false for a single greeting", () => {
    expect(detectRepeatedParagraph(GREET)).toBe(false);
  });

  it("is true when the same paragraph is repeated 3+ times", () => {
    expect(detectRepeatedParagraph([GREET, GREET, GREET].join("\n\n"))).toBe(true);
  });

  it("is false for two repeats only", () => {
    expect(detectRepeatedParagraph([GREET, GREET].join("\n\n"))).toBe(false);
  });

  it("is false for a normal multi-paragraph answer", () => {
    expect(
      detectRepeatedParagraph(
        "Voici les pièces.\n\nLa pièce 1 est l'assignation.\n\nLa pièce 2 est le contrat.",
      ),
    ).toBe(false);
  });

  it("detects the same sentence glued three times without blank lines", () => {
    expect(detectRepeatedParagraph(GREET + GREET + GREET)).toBe(true);
  });

  it("ne coupe pas 300 caractères de '_'", () => {
    expect(detectRepeatedParagraph("_".repeat(300))).toBe(false);
  });

  it("ne coupe pas un tableau de 3 lignes identiques sans texte", () => {
    const row = "|" + " --- |".repeat(14);
    expect(detectRepeatedParagraph([row, row, row].join("\n") + "\n")).toBe(false);
  });

  it("coupe toujours une vraie boucle de phrase répétée 3×", () => {
    expect(detectRepeatedParagraph("Intro. " + GREET + GREET + GREET)).toBe(true);
  });

  it("ne regarde que les 2 000 derniers caractères", () => {
    const loop = GREET + GREET + GREET;
    const tail = Array.from({ length: 120 }, (_, i) => `Mot${i} distinct ${i * 7}.`).join(" ");
    expect(tail.length).toBeGreaterThan(2000);
    expect(detectRepeatedParagraph(loop + " " + tail)).toBe(false);
  });
});

describe("appendAndShouldAbort", () => {
  it("does not abort after a single greeting delta", () => {
    expect(appendAndShouldAbort("", GREET)).toEqual({ text: GREET, abort: false });
  });

  it("aborts after the third greeting is appended", () => {
    const once = appendAndShouldAbort("", GREET);
    const twice = appendAndShouldAbort(once.text, GREET);
    const thrice = appendAndShouldAbort(twice.text, GREET);
    expect(twice.abort).toBe(false);
    expect(thrice.abort).toBe(true);
    expect(thrice.text).toBe(GREET + GREET + GREET);
  });
});

async function run(chunks: Array<{ type: string; [k: string]: unknown }>, onAbort: () => void) {
  const out: Array<{ type: string; [k: string]: unknown }> = [];
  const ts = createRepeatGuardTransform(onAbort);
  const writer = ts.writable.getWriter();
  const reader = ts.readable.getReader();
  const done = (async () => {
    for (;;) {
      const r = await reader.read();
      if (r.done) return;
      out.push(r.value);
    }
  })();
  for (const c of chunks) await writer.write(c);
  await writer.close();
  await done;
  return out;
}

describe("createRepeatGuardTransform", () => {
  const delta = (d: string) => ({ type: "text-delta", id: "t1", delta: d });

  it("repeatAcc remis à zéro à chaque start-step", async () => {
    let aborted = 0;
    // 2 répétitions dans chaque step : jamais 3 d'affilée si l'accumulateur est remis à zéro.
    await run(
      [
        { type: "start-step" },
        delta(GREET),
        delta(GREET),
        { type: "start-step" },
        delta(GREET),
        delta(GREET),
      ],
      () => aborted++,
    );
    expect(aborted).toBe(0);
  });

  it("abort + message texte quand le modèle boucle", async () => {
    let aborted = 0;
    const out = await run(
      [{ type: "start-step" }, delta(GREET), delta(GREET), delta(GREET), delta("suite")],
      () => aborted++,
    );
    expect(aborted).toBe(1);
    const texts = out.filter((c) => c.type === "text-delta").map((c) => c.delta);
    expect(texts).toContain(REPEAT_ABORT_MESSAGE);
    expect(texts).not.toContain("suite");
    expect(REPEAT_ABORT_MESSAGE).toBe("Réponse interrompue : le modèle se répétait.");
  });
});
