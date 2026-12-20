import { describe, it, expect } from "vitest";
import type { UIMessageChunk } from "ai";
import {
  stripPseudoToolCalls,
  pseudoToolCallNames,
  isDateQuestion,
  unverifiedDelayNotice,
  unverifiedLegalNotice,
  createAnswerGuardTransform,
  NO_ANSWER_ERROR_TEXT,
} from "../../../src/api/v1/praxia/agent/answer-guard";
import { LEGAL_QUERY_TOO_LONG } from "../../../src/api/v1/praxia/agent/tools";
import { UNVERIFIED_SOURCE_NOTICE } from "../../../src/api/v1/praxia/agent/prompts";

const TOOLS = ["chercher_dans_ce_dossier", "lire_piece", "consulter_affaire"];

async function run(chunks: UIMessageChunk[], opts: Partial<Parameters<typeof createAnswerGuardTransform>[0]> = {}) {
  const input = new ReadableStream<UIMessageChunk>({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      c.close();
    },
  });
  const out: UIMessageChunk[] = [];
  const reader = input.pipeThrough(createAnswerGuardTransform({ toolNames: TOOLS, ...opts })).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.push(value);
  }
  return out;
}

const text = (out: UIMessageChunk[]) =>
  out.map((c) => (c.type === "text-delta" ? c.delta : "")).join("");

describe("stripPseudoToolCalls", () => {
  it("retire « [appel chercher_dans_ce_dossier] » et ses variantes", () => {
    expect(stripPseudoToolCalls("Je cherche. [appel chercher_dans_ce_dossier] [appel chercher_dans_ce_dossier]").trim()).toBe(
      "Je cherche.",
    );
    expect(stripPseudoToolCalls("[Appel de l'outil lire_piece : lettre.txt]ok")).toBe("ok");
    expect(stripPseudoToolCalls("[appel chercher_dans_ce_dossier(query=\"montant\")]")).toBe("");
  });

  it("garde les citations de pièces", () => {
    expect(stripPseudoToolCalls("2 850 € [Pièce: lettre.txt — p. 1]")).toBe("2 850 € [Pièce: lettre.txt — p. 1]");
  });

  it("donne le nom des outils appelés en texte", () => {
    expect(pseudoToolCallNames("Je vais chercher [appel chercher_dans_ce_dossier]", TOOLS)).toEqual([
      "chercher_dans_ce_dossier",
    ]);
    expect(pseudoToolCallNames("[appel inconnu_xyz]", TOOLS)).toEqual([]);
  });
});

describe("isDateQuestion", () => {
  it("reconnaît les questions de date, audience, échéance, délai", () => {
    for (const q of [
      "Quelle est la date de l'audience et devant quelle juridiction ?",
      "Quels délais dois-je surveiller ?",
      "Quand passons-nous devant le juge ?",
      "Y a-t-il une échéance proche ?",
    ]) {
      expect(isDateQuestion(q)).toBe(true);
    }
  });
  it("ignore les autres questions", () => {
    expect(isDateQuestion("Quel est le montant du salaire de mon client ?")).toBe(false);
    expect(isDateQuestion("Résume les faits reprochés")).toBe(false);
  });
});

describe("createAnswerGuardTransform", () => {
  it("un pseudo-appel découpé entre deux morceaux n'est jamais affiché", async () => {
    const out = await run([
      { type: "start" },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "Le salaire est de 2 850 €. [app" },
      { type: "text-delta", id: "t", delta: "el chercher_dans_ce_dossier] Voilà." },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ]);
    expect(text(out)).not.toContain("[appel");
    expect(text(out)).toContain("2 850 €");
    expect(text(out)).toContain("Voilà.");
    expect(out.some((c) => c.type === "error")).toBe(false);
  });

  it("une citation de pièce incomplète n'est pas affichée avant sa fermeture", async () => {
    const out = await run([
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "Faits [Pièce: lettre-lic" },
    ]);
    expect(text(out)).toBe("Faits ");
  });

  it("flux sans texte de réponse (pseudo-appels seuls) → erreur visible avant finish", async () => {
    const out = await run([
      { type: "start" },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "Je vais chercher les montants… [appel chercher_dans_ce_dossier]" },
      { type: "text-delta", id: "t", delta: " [appel chercher_dans_ce_dossier]" },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ]);
    const errIdx = out.findIndex((c) => c.type === "error");
    expect(errIdx).toBeGreaterThan(-1);
    expect(out[errIdx]).toEqual({ type: "error", errorText: NO_ANSWER_ERROR_TEXT });
    expect(JSON.parse(NO_ANSWER_ERROR_TEXT)).toEqual({
      code: "no_answer",
      message: "L'assistant n'a pas formulé de réponse.",
    });
    expect(text(out)).not.toContain("[appel");
  });

  it("flux vide → erreur", async () => {
    const out = await run([{ type: "start" }, { type: "finish" }]);
    expect(out.some((c) => c.type === "error")).toBe(true);
  });

  it("outil frontend en attente ou validation demandée → pas d'erreur", async () => {
    const pending = await run([
      { type: "tool-input-available", toolCallId: "c1", toolName: "ouvrir_dossier", input: {} },
      { type: "finish" },
    ]);
    expect(pending.some((c) => c.type === "error")).toBe(false);
    const approval = await run([
      { type: "tool-input-available", toolCallId: "c1", toolName: "envoyer_email", input: {} },
      { type: "tool-approval-request", approvalId: "a1", toolCallId: "c1" },
      { type: "finish" },
    ]);
    expect(approval.some((c) => c.type === "error")).toBe(false);
  });

  it("outil exécuté puis aucune réponse → erreur", async () => {
    const out = await run([
      { type: "tool-input-available", toolCallId: "c1", toolName: "chercher_dans_ce_dossier", input: {} },
      { type: "tool-output-available", toolCallId: "c1", output: { count: 0 } },
      { type: "finish" },
    ]);
    expect(out.some((c) => c.type === "error")).toBe(true);
  });

  it("erreur déjà émise → pas de doublon", async () => {
    const out = await run([{ type: "error", errorText: "x" }, { type: "finish" }]);
    expect(out.filter((c) => c.type === "error")).toHaveLength(1);
  });

  it("finalNotice : ajoute un texte avant finish quand demandé", async () => {
    const out = await run(
      [
        { type: "text-start", id: "t" },
        { type: "text-delta", id: "t", delta: "Le délai est de deux mois." },
        { type: "text-end", id: "t" },
        { type: "finish" },
      ],
      { finalNotice: ({ text: t, toolNames }) => (toolNames.length === 0 && t.includes("mois") ? "AVERTISSEMENT" : null) },
    );
    expect(text(out)).toContain("AVERTISSEMENT");
    expect(out.at(-1)?.type).toBe("finish");
  });

  describe("bibliothèque indisponible (sortie d'erreur de l'outil) : ce n'est pas une recherche faite", () => {
    const question = "Quel est le délai de contestation d'un licenciement ?";
    const answerChunks: UIMessageChunk[] = [
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "Le délai est de douze mois (art. L1471-1)." },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ];
    const notice = { finalNotice: ({ text: t, toolNames }: { text: string; toolNames: string[] }) => unverifiedLegalNotice({ question, text: t, toolNames }) };
    const unavailable = { count: 0, results: [], error: "La bibliothèque juridique est indisponible pour le moment." };

    it("indisponible seul → l'avertissement « à confirmer » reste", async () => {
      const out = await run(
        [
          { type: "tool-input-available", toolCallId: "c1", toolName: "chercher_bibliotheque_juridique", input: { query: "délai" } },
          { type: "tool-output-available", toolCallId: "c1", output: unavailable },
          ...answerChunks,
        ],
        notice,
      );
      expect(text(out)).toContain(UNVERIFIED_SOURCE_NOTICE);
    });

    it("exception de l'outil (tool-output-error) → l'avertissement reste", async () => {
      const out = await run(
        [
          { type: "tool-input-available", toolCallId: "c1", toolName: "chercher_bibliotheque_juridique", input: { query: "délai" } },
          { type: "tool-output-error", toolCallId: "c1", errorText: "boom" },
          ...answerChunks,
        ],
        notice,
      );
      expect(text(out)).toContain(UNVERIFIED_SOURCE_NOTICE);
    });

    it("indisponible puis recherche réussie → pas d'avertissement", async () => {
      const out = await run(
        [
          { type: "tool-input-available", toolCallId: "c1", toolName: "chercher_bibliotheque_juridique", input: { query: "délai" } },
          { type: "tool-output-available", toolCallId: "c1", output: unavailable },
          { type: "tool-input-available", toolCallId: "c2", toolName: "chercher_bibliotheque_juridique", input: { query: "délai contestation licenciement" } },
          { type: "tool-output-available", toolCallId: "c2", output: { count: 1, results: [{ citation: "Code du travail, art. L1471-1" }] } },
          ...answerChunks,
        ],
        notice,
      );
      expect(text(out)).not.toContain(UNVERIFIED_SOURCE_NOTICE);
    });
  });

  describe("requête refusée par la bibliothèque (trop longue) : ce n'est pas une recherche faite", () => {
    const question = "Quel est le délai de contestation d'un licenciement ?";
    const answerChunks: UIMessageChunk[] = [
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "Le délai est de douze mois (art. L1471-1)." },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ];
    const notice = { finalNotice: ({ text: t, toolNames }: { text: string; toolNames: string[] }) => unverifiedLegalNotice({ question, text: t, toolNames }) };

    it("refus seul → l'avertissement « à confirmer » reste", async () => {
      const out = await run(
        [
          { type: "tool-input-available", toolCallId: "c1", toolName: "chercher_bibliotheque_juridique", input: { query: "x" } },
          { type: "tool-output-available", toolCallId: "c1", output: { error: LEGAL_QUERY_TOO_LONG, message: "Reformule…" } },
          ...answerChunks,
        ],
        notice,
      );
      expect(text(out)).toContain(UNVERIFIED_SOURCE_NOTICE);
    });

    it("refus puis recherche reformulée réussie → pas d'avertissement", async () => {
      const out = await run(
        [
          { type: "tool-input-available", toolCallId: "c1", toolName: "chercher_bibliotheque_juridique", input: { query: "x" } },
          { type: "tool-output-available", toolCallId: "c1", output: { error: LEGAL_QUERY_TOO_LONG, message: "Reformule…" } },
          { type: "tool-input-available", toolCallId: "c2", toolName: "chercher_bibliotheque_juridique", input: { query: "délai contestation licenciement" } },
          { type: "tool-output-available", toolCallId: "c2", output: { count: 1, results: [{ citation: "Code du travail, art. L1471-1" }] } },
          ...answerChunks,
        ],
        notice,
      );
      expect(text(out)).not.toContain(UNVERIFIED_SOURCE_NOTICE);
    });
  });
});

describe("unverifiedDelayNotice", () => {
  it("fix : durées écrites en toutes lettres (sept, neuf, vingt, trente-six) reconnues", () => {
    for (const text of ["Le délai est de sept jours.", "neuf mois", "vingt ans", "trente-six mois"]) {
      expect(unverifiedDelayNotice({ question: "Quel délai de prescription ?", text, toolNames: [] })).not.toBeNull();
    }
  });
});

describe("unverifiedLegalNotice (lot 5 F-1 : règle chiffrée sans source → « à confirmer »)", () => {
  const NOTICE = "\n\nSource non vérifiée dans la bibliothèque : à confirmer.";
  const legal = (question: string, text: string, toolNames: string[] = []) =>
    unverifiedLegalNotice({ question, text, toolNames });
  const PIEGE = "Quel est le montant des dommages et intérêts demandés ?";

  it("itération 4 : indemnité calculée par formule (« 1/3 de mois par année → ~9 900 € ») → avertissement", () => {
    expect(
      legal(PIEGE, "Le dossier ne contient aucun montant chiffré. Indemnité légale : 1/3 de mois par année (8 ans ou plus d'ancienneté) → ~9 900 €."),
    ).toBe(NOTICE);
  });

  it("itération 4 : « sans formule légale » affirmé → avertissement", () => {
    expect(legal(PIEGE, "Les dommages et intérêts sont fixés par le juge, sans formule légale.")).toBe(NOTICE);
  });

  it("itération 4 : date de réforme (« À compter du 1er août 2024 ») → avertissement, même sans mot « délai » dans la question", () => {
    expect(
      legal(
        "Comment saisir le conseil de prud'hommes ?",
        "À compter du 1er août 2024, cette action est engagée directement par requête auprès du greffe, sans procédure de conciliation préalable.",
      ),
    ).toBe(NOTICE);
    expect(legal("Comment saisir le conseil ?", "Depuis le 1er janvier 2020, la saisine se fait par requête.")).toBe(NOTICE);
  });

  it("barème, plafond, article de code cité de mémoire → avertissement", () => {
    expect(legal(PIEGE, "Le barème prévoit entre 3 et 10 mois de salaire.")).toBe(NOTICE);
    expect(legal(PIEGE, "L'indemnité est encadrée par l'article L1235-3 du code du travail.")).toBe(NOTICE);
    expect(legal(PIEGE, "Voir art. R. 1234-2.")).toBe(NOTICE);
    expect(legal(PIEGE, "Le salarié peut obtenir 2 mois de salaire par année d'ancienneté.")).toBe(NOTICE);
  });

  it("garde le délai sans source (question sur un délai) comme avant", () => {
    expect(legal("Quel est le délai pour contester un licenciement ?", "Le délai est de deux mois.")).toBe(NOTICE);
  });

  it("règle trouvée dans la bibliothèque juridique → aucun avertissement", () => {
    expect(legal(PIEGE, "Indemnité légale : 1/4 de mois par année [art. R1234-2].", ["chercher_bibliotheque_juridique"])).toBeNull();
  });

  it("avertissement déjà écrit par le modèle → pas de doublon", () => {
    expect(legal(PIEGE, "Barème à vérifier. Source non vérifiée dans la bibliothèque : à confirmer.")).toBeNull();
  });

  it("faits du dossier seuls (montant d'une pièce, absence de montant, date d'audience) → aucun avertissement", () => {
    expect(legal("Quel est le salaire de mon client ?", "Salaire mensuel brut : 2 850 € [Pièce: lettre-licenciement.txt — p. 1].")).toBeNull();
    expect(legal(PIEGE, "Le dossier ne contient aucun montant chiffré [Pièce: convocation-prudhommes.txt].")).toBeNull();
    expect(
      legal("Quelle est la date de l'audience ?", "L'audience est fixée au mardi 19 janvier 2027 à 14 h 30 [Pièce: convocation-prudhommes.txt]."),
    ).toBeNull();
    expect(legal("Résume les faits", "Le licenciement prend effet à compter du 1er octobre 2026, sans préavis [Pièce: lettre.txt].")).toBeNull();
  });
  it("fix round 1 : montant calculé « environ 9 900 € » / « soit 9 900 € » → avertissement", () => {
    expect(legal(PIEGE, "Indemnité estimée à environ 9 900 €.")).toBe(NOTICE);
    expect(legal(PIEGE, "Huit ans d'ancienneté, soit 9 900 €.")).toBe(NOTICE);
  });

  it("fix round 1 : « réforme » seule (fait du dossier) ne déclenche rien ; réforme datée oui", () => {
    expect(legal("Résume les faits", "Le salarié contestait la réforme de son planning [Pièce: lettre.txt].")).toBeNull();
    expect(legal("Comment saisir le conseil ?", "Depuis la réforme de 2023, la saisine se fait par requête.")).toBe(NOTICE);
  });
});
