import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GLINER_LOAD_MARGIN_MS,
  GLINER_TIMEOUT_MAX_MS,
  GlinerUnavailableError,
  detect,
  detectSync,
  glinerReady,
  glinerTimeoutForWindows,
  setGlinerDetector,
} from "../src/detector.js";
import { GlinerDecodeError, countGlinerWindows } from "../src/gliner-span.js";
import type { GlinerDetector, PiiEntity } from "../src/index.js";

afterEach(() => {
  setGlinerDetector(null);
  vi.restoreAllMocks();
});

describe("detectSync", () => {
  it("returns regex entities + redacted text without any GLiNER call", () => {
    const text = "Email a@b.io et SIRET 73282932000074";
    const { entities, redactedText } = detectSync(text);
    expect(entities.length).toBeGreaterThanOrEqual(2);
    expect(redactedText).toContain("[email 1]");
    expect(redactedText).toContain("[siret 1]");
  });
});

describe("detect (with GLiNER injected)", () => {
  it("merges regex + GLiNER entities, regex wins on overlap", async () => {
    // Regex va attraper "a@b.io" comme email. On simule un GLiNER qui veut
    // aussi marquer la même plage comme "person_name" → doit être rejeté.
    const gliner: GlinerDetector = {
      detect: () =>
        Promise.resolve<PiiEntity[]>([
          {
            type: "person_name",
            method: "gliner",
            start: 0,
            end: 6,
            value: "a@b.io",
            confidence: 0.7,
          },
          {
            type: "person_name",
            method: "gliner",
            start: 20,
            end: 26,
            value: "Dupont",
            confidence: 0.9,
          },
        ]),
    };
    setGlinerDetector(gliner);

    const text = "a@b.io a vu maitre Dupont";
    const { entities } = await detect(text);
    const emailFromRegex = entities.find((e) => e.type === "email");
    expect(emailFromRegex).toBeDefined();
    expect(emailFromRegex?.method).toBe("regex");
    // L'entité GLiNER chevauchante a été rejetée
    const overlapping = entities.find(
      (e) => e.method === "gliner" && e.value === "a@b.io",
    );
    expect(overlapping).toBeUndefined();
    // L'entité non chevauchante est gardée
    const dupont = entities.find((e) => e.value === "Dupont");
    expect(dupont).toBeDefined();
    expect(dupont?.method).toBe("gliner");
  });

  it("falls back to regex if GLiNER throws", async () => {
    const gliner: GlinerDetector = {
      detect: () => Promise.reject(new Error("model not loaded")),
    };
    setGlinerDetector(gliner);

    const text = "Email test@example.com";
    const { entities } = await detect(text);
    expect(entities.find((e) => e.type === "email")).toBeDefined();
  });

  it("can be disabled via enableGliner: false", async () => {
    let called = false;
    setGlinerDetector({
      detect: () => {
        called = true;
        return Promise.resolve<PiiEntity[]>([]);
      },
    });
    await detect("a@b.io", { enableGliner: false });
    expect(called).toBe(false);
  });

  it("respects glinerThreshold option (passed through)", async () => {
    let receivedThreshold = -1;
    const gliner: GlinerDetector = {
      detect: (_text, threshold) => {
        receivedThreshold = threshold;
        return Promise.resolve<PiiEntity[]>([]);
      },
    };
    setGlinerDetector(gliner);
    await detect("test", { glinerThreshold: 0.8 });
    expect(receivedThreshold).toBe(0.8);
  });

  it("filters out gliner entities not in `types` allow-list", async () => {
    const gliner: GlinerDetector = {
      detect: () =>
        Promise.resolve<PiiEntity[]>([
          makeGliner("person_name", "Léa", 0, 3),
          makeGliner("address", "12 rue X", 5, 13),
        ]),
    };
    setGlinerDetector(gliner);
    const { entities } = await detect("Léa : 12 rue X", { types: ["person_name"] });
    expect(entities.every((e) => e.type === "person_name")).toBe(true);
  });
});

describe("signal strict GLiNER (glinerRan / glinerReady / requireGliner)", () => {
  const SECRET = "Hortense Vaillancourt-Bérard";

  it("glinerRan=false pour detectSync et pour detect sans détecteur enregistré", async () => {
    expect(detectSync("texte").glinerRan).toBe(false);
    expect((await detect("texte")).glinerRan).toBe(false);
  });

  it("glinerRan=true quand GLiNER a tourné, même s'il ne trouve rien", async () => {
    setGlinerDetector({ detect: () => Promise.resolve<PiiEntity[]>([]) });
    expect((await detect("texte neutre")).glinerRan).toBe(true);
  });

  it("glinerRan=false quand GLiNER plante en mode par défaut (repli regex inchangé)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    setGlinerDetector({ detect: () => Promise.reject(new Error("boom")) });
    const r = await detect("Email test@example.com");
    expect(r.glinerRan).toBe(false);
    expect(r.entities.find((e) => e.type === "email")).toBeDefined();
  });

  it("glinerReady() reflète l'enregistrement et l'état de chargement du détecteur", () => {
    expect(glinerReady()).toBe(false);
    let ready = false;
    setGlinerDetector({ detect: () => Promise.resolve([]), isReady: () => ready });
    expect(glinerReady()).toBe(false);
    ready = true;
    expect(glinerReady()).toBe(true);
    // Un détecteur sans isReady() est considéré prêt dès qu'il est enregistré.
    setGlinerDetector({ detect: () => Promise.resolve([]) });
    expect(glinerReady()).toBe(true);
  });

  it("requireGliner + aucun détecteur ⇒ GlinerUnavailableError, log sans le texte", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const err = await detect(`Lettre pour ${SECRET}`, { requireGliner: true }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GlinerUnavailableError);
    expect((err as GlinerUnavailableError).reason).toBe("not_registered");
    expect(String((err as Error).message)).not.toContain("Hortense");
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Hortense");
  });

  it("requireGliner + GLiNER qui plante ⇒ GlinerUnavailableError, jamais de repli regex", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    setGlinerDetector({
      detect: (text) => Promise.reject(new Error(`échec sur ${text}`)),
    });
    const err = await detect(`Email a@b.io pour ${SECRET}`, { requireGliner: true }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GlinerUnavailableError);
    expect((err as GlinerUnavailableError).reason).toBe("failed");
    // Ni le message, ni les logs ne recopient le texte (même si l'erreur sous-jacente le contient).
    expect(String((err as Error).message)).not.toContain("Hortense");
    const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
    expect(logged).not.toContain("Hortense");
    expect(logged).not.toContain("a@b.io");
  });

  it("requireGliner + enableGliner:false est une configuration contradictoire ⇒ erreur", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setGlinerDetector({ detect: () => Promise.resolve([]) });
    await expect(
      detect("x", { requireGliner: true, enableGliner: false }),
    ).rejects.toBeInstanceOf(GlinerUnavailableError);
  });

  it("requireGliner + GLiNER OK ⇒ résultat normal avec glinerRan=true", async () => {
    setGlinerDetector({
      detect: () => Promise.resolve([makeGliner("person_name", "Hortense", 4, 12)]),
    });
    const r = await detect("Pour Hortense.", { requireGliner: true });
    expect(r.glinerRan).toBe(true);
    expect(r.redactedText).not.toContain("Hortense");
  });
});

describe("robustesse GLiNER (revue r1 : décodage, timeout, logs)", () => {
  const SECRET = "Hortense Vaillancourt-Bérard";
  const never = (): Promise<PiiEntity[]> => new Promise<PiiEntity[]>(() => undefined);

  it("strict + incohérence de décodage ⇒ GlinerUnavailableError reason=decode_error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setGlinerDetector({ detect: () => Promise.reject(new GlinerDecodeError("logits_shape_mismatch")) });
    const err = await detect(`Pour ${SECRET}`, { requireGliner: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GlinerUnavailableError);
    expect((err as GlinerUnavailableError).reason).toBe("decode_error");
    expect(JSON.stringify(warn.mock.calls)).toContain("error=GlinerDecodeError");
  });

  it("non strict + GLiNER qui plante ⇒ le log ne recopie ni le texte ni le message d'erreur", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setGlinerDetector({ detect: (text) => Promise.reject(new Error(`échec sur ${text}`)) });
    const r = await detect(`Email a@b.io pour ${SECRET}`);
    expect(r.glinerRan).toBe(false);
    const logged = JSON.stringify([...error.mock.calls, ...warn.mock.calls]);
    expect(logged).not.toContain("Hortense");
    expect(logged).not.toContain("a@b.io");
    expect(logged).not.toContain("échec sur");
    expect(logged).toContain("error=Error");
  });

  it("strict + GLiNER qui ne répond pas ⇒ refus reason=timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setGlinerDetector({ detect: never });
    const err = await detect(`Pour ${SECRET}`, { requireGliner: true, glinerTimeoutMs: 20 }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GlinerUnavailableError);
    expect((err as GlinerUnavailableError).reason).toBe("timeout");
  });

  it("non strict + GLiNER qui ne répond pas ⇒ repli regex après le timeout", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    setGlinerDetector({ detect: never });
    const r = await detect("Email test@example.com", { glinerTimeoutMs: 20 });
    expect(r.glinerRan).toBe(false);
    expect(r.entities.find((e) => e.type === "email")).toBeDefined();
  });

  it("un échec tardif après le timeout ne produit pas de rejet non géré", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let rejectLate: (e: Error) => void = () => undefined;
    setGlinerDetector({
      detect: () => new Promise<PiiEntity[]>((_, rej) => { rejectLate = rej; }),
    });
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      await expect(
        detect("x", { requireGliner: true, glinerTimeoutMs: 10 }),
      ).rejects.toBeInstanceOf(GlinerUnavailableError);
      rejectLate(new Error("late"));
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});

function makeGliner(
  type: PiiEntity["type"],
  value: string,
  start: number,
  end: number,
): PiiEntity {
  return { type, method: "gliner", start, end, value, confidence: 0.8 };
}

describe("timeout GLiNER proportionnel au nombre de fenêtres", () => {
  it("20 s + 5 s × fenêtres, plafonné à 15 min", () => {
    expect(glinerTimeoutForWindows(0)).toBe(20_000);
    expect(glinerTimeoutForWindows(1)).toBe(25_000);
    expect(glinerTimeoutForWindows(18)).toBe(110_000);
    expect(glinerTimeoutForWindows(176)).toBe(900_000); // atteint juste le plafond
    expect(glinerTimeoutForWindows(177)).toBe(900_000);
    expect(glinerTimeoutForWindows(500)).toBe(900_000);
    expect(GLINER_TIMEOUT_MAX_MS).toBe(15 * 60_000);
  });

  it("compte les fenêtres comme l'inférence (384 mots, recouvrement 32)", () => {
    expect(countGlinerWindows("")).toBe(0);
    expect(countGlinerWindows("­⁠")).toBe(0);
    expect(countGlinerWindows("Pour Hortense Dupont.")).toBe(1);
    expect(countGlinerWindows("mot ".repeat(384))).toBe(1);
    expect(countGlinerWindows("mot ".repeat(385))).toBe(2);
    expect(countGlinerWindows("mot ".repeat(384 + 352))).toBe(2);
    expect(countGlinerWindows("mot ".repeat(384 + 353))).toBe(3);
    // U+200B sépare deux mots (comme dans l'inférence)
    expect(countGlinerWindows("mot​".repeat(385))).toBe(2);
  });

  const never = (): Promise<PiiEntity[]> => new Promise<PiiEntity[]>(() => undefined);

  it.each([
    ["1 fenêtre", "Pour Hortense Dupont."],
    ["21 fenêtres", "mot ".repeat(7_300)],
    ["plafond (> 176 fenêtres)", "mot ".repeat(70_000)],
  ])("strict : un dépassement aboutit toujours à un refus (%s)", async (_label, text) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const limit = glinerTimeoutForWindows(countGlinerWindows(text));
    vi.useFakeTimers();
    try {
      setGlinerDetector({ detect: never });
      let settled = false;
      const outcome = detect(text, { requireGliner: true }).then(
        () => "resolved" as const,
        (e: unknown) => e,
      );
      void outcome.finally(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(limit - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const err = await outcome;
      expect(err).toBeInstanceOf(GlinerUnavailableError);
      expect((err as GlinerUnavailableError).reason).toBe("timeout");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("marge de chargement au premier appel GLiNER", () => {
  const TEXT = "Pour Hortense Dupont."; // 1 fenêtre : 25 s, + 60 s tant que non chargé

  /** Faux GLiNER : charge en `loadMs` au 1er appel (null = jamais), puis répond ou bloque. */
  function loadingDetector(loadMs: number | null, afterLoad: "answer" | "hang"): GlinerDetector {
    let ready = false;
    return {
      isReady: () => ready,
      detect: () =>
        new Promise<PiiEntity[]>((resolve) => {
          if (ready) {
            if (afterLoad === "answer") resolve([]);
            return;
          }
          if (loadMs === null) return;
          setTimeout(() => {
            ready = true;
            resolve([]);
          }, loadMs);
        }),
    };
  }

  function start(): { outcome: Promise<unknown>; settled: () => boolean } {
    let done = false;
    const outcome = detect(TEXT, { requireGliner: true }).then(
      (r) => r,
      (e: unknown) => e,
    );
    void outcome.finally(() => {
      done = true;
    });
    return { outcome, settled: () => done };
  }

  it("chargement lent au premier appel (30 s) puis 1 fenêtre : accepté", async () => {
    vi.useFakeTimers();
    try {
      setGlinerDetector(loadingDetector(30_000, "answer"));
      const run = start();
      await vi.advanceTimersByTimeAsync(30_000);
      const r = await run.outcome;
      expect(r).not.toBeInstanceOf(Error);
      expect(r).toMatchObject({ glinerRan: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("chargement qui dépasse le plafond : refus strict, reason timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers();
    try {
      setGlinerDetector(loadingDetector(null, "answer"));
      const limit = glinerTimeoutForWindows(1) + GLINER_LOAD_MARGIN_MS;
      expect(limit).toBe(85_000);
      const run = start();
      await vi.advanceTimersByTimeAsync(limit - 1);
      expect(run.settled()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const err = await run.outcome;
      expect(err).toBeInstanceOf(GlinerUnavailableError);
      expect((err as GlinerUnavailableError).reason).toBe("timeout");
    } finally {
      vi.useRealTimers();
    }
  });

  it("second appel, modèle déjà chargé : délai normal, sans marge", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers();
    try {
      setGlinerDetector(loadingDetector(10_000, "hang"));
      const first = start();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await first.outcome).toMatchObject({ glinerRan: true });

      const second = start(); // chargé : 25 s, pas 85 s
      await vi.advanceTimersByTimeAsync(glinerTimeoutForWindows(1) - 1);
      expect(second.settled()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const err = await second.outcome;
      expect(err).toBeInstanceOf(GlinerUnavailableError);
      expect((err as GlinerUnavailableError).reason).toBe("timeout");
    } finally {
      vi.useRealTimers();
    }
  });
});
