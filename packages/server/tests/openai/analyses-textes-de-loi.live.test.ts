// Preuve RÉELLE contre le serveur juridique (sautée par défaut) : trois affaires fictives, une requête chacune,
// l'une après l'autre. Vrai détecteur de noms (GLiNER, s'il est déjà sur le disque : aucun téléchargement), vrai
// client HTTP ; seul le modèle de rédaction est simulé. Affiche le corps réellement envoyé et les citations reçues.
// Lancer : PRAXIA_LEGAL_API_LIVE=1 PRAXIA_GLINER_DOWNLOAD=0 vitest run tests/openai/analyses-textes-de-loi.live.test.ts
// Jeton : PRAXIA_LEGAL_API_TOKEN ou ~/.praxia/legal-api-token (jamais affiché).
// Relevé : écrit dans le fichier PRAXIA_LIVE_REPORT s'il est donné (la console de vitest est muette ici).
import { appendFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { handleChatCompletions } from "../../src/api/v1/openai/chat-completions.js";
import type { PraxiaSource } from "../../src/api/v1/openai/system-persona.js";
import { createRemoteLegalSearchService } from "../../src/legal-remote/remote-search.js";
import { registerBackendGlinerDetector, warmBackendGlinerDetector } from "../../src/pii-bootstrap.js";
import { makeCtx } from "./_fixtures.js";

const live = process.env.PRAXIA_LEGAL_API_LIVE === "1";
const report = (text: string): void =>
  process.env.PRAXIA_LIVE_REPORT ? appendFileSync(process.env.PRAXIA_LIVE_REPORT, `${text}\n`) : console.log(text);

const CASES = [
  {
    name: "travail",
    caseFile: {
      id: "fictif-travail",
      jurisdiction_id: "FR",
      title: "Benali c/ Transports Lemarchand",
      matter: "Licenciement pour faute grave",
      client_name: "Karim Benali",
      opposing_party: "SARL Transports Lemarchand",
    },
    piece:
      "Monsieur Karim Benali, chauffeur depuis le 2 mai 2017, a été convoqué à un entretien préalable le 3 mars 2025 puis " +
      "licencié pour faute grave le 14 mars 2025 par la SARL Transports Lemarchand (Nanterre). Salaire : 2 850 euros. " +
      "Il soutient que le licenciement est sans cause réelle et sérieuse au sens de l'article L. 1232-1 du Code du travail " +
      "et réclame l'indemnité de licenciement prévue à l'article L. 1234-9 du Code du travail ainsi qu'une indemnité compensatrice de préavis.",
    forbidden: [/benali/i, /karim/i, /lemarchand/i, /nanterre/i, /2017|2025/, /2 ?850/],
  },
  {
    name: "bail d'habitation",
    caseFile: {
      id: "fictif-bail",
      jurisdiction_id: "FR",
      title: "Moreau c/ Girard",
      matter: "Bail d'habitation - loyers impayés",
      client_name: "Hélène Moreau",
      opposing_party: "Thomas Girard",
    },
    piece:
      "Madame Hélène Moreau, bailleresse, a donné à bail d'habitation à Monsieur Thomas Girard un appartement situé 8 rue Pasteur à Lyon, " +
      "loyer 780 euros. Les loyers impayés atteignent 4 680 euros au 1er février 2025. Un commandement de payer visant la clause résolutoire " +
      "a été délivré le 12 février 2025. Le locataire invoque un logement indécent et la restitution du dépôt de garantie. " +
      "La bailleresse demande l'expulsion du locataire.",
    forbidden: [/moreau/i, /h[ée]l[èe]ne/i, /girard/i, /thomas/i, /pasteur/i, /lyon/i, /2025/, /780|4 ?680/],
  },
  {
    name: "responsabilité civile",
    caseFile: {
      id: "fictif-rc",
      jurisdiction_id: "FR",
      title: "Petit c/ Supermarché Fontaine",
      matter: "Responsabilité civile - chute dans un magasin",
      client_name: "Lucie Petit",
      opposing_party: "SAS Supermarché Fontaine",
    },
    piece:
      "Le 9 novembre 2024, Madame Lucie Petit a chuté sur une flaque d'huile dans le magasin de la SAS Supermarché Fontaine à Rennes. " +
      "Elle invoque la responsabilité du fait des choses sur le fondement de l'article 1242 du Code civil, le magasin étant gardien de la chose. " +
      "Elle demande la réparation de son préjudice corporel (fracture du poignet, 45 jours d'arrêt) et de son préjudice moral, soit 18 500 euros. " +
      "L'assureur oppose la faute de la victime et conteste le lien de causalité.",
    forbidden: [/petit/i, /lucie/i, /fontaine/i, /rennes/i, /2024/, /18 ?500/, /\b45\b/],
  },
] as const;

describe.skipIf(!live)("analyses d'une affaire française — serveur juridique réel", () => {
  it("three fictitious cases, one request each, sent one after the other", async () => {
    registerBackendGlinerDetector({ download: false });
    // Comme à l'ouverture d'une affaire : le détecteur est chargé avant la première génération.
    const warmStarted = Date.now();
    expect(await warmBackendGlinerDetector()).toBe(true);
    report(`préchauffage du détecteur : ${Date.now() - warmStarted} ms, aucune requête`);
    const sent: string[] = [];
    const loggingFetch: typeof fetch = (input, init) => {
      // Le corps réellement envoyé (jamais les en-têtes : le jeton y est).
      sent.push(`${init?.method ?? "GET"} ${new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).pathname} ${typeof init?.body === "string" ? init.body : ""}`);
      return fetch(input, init);
    };
    const remote = createRemoteLegalSearchService(process.env, { fetchImpl: loggingFetch });
    expect(remote).not.toBeNull();
    expect(await remote!.available()).toBe(true);

    for (const c of CASES) {
      sent.length = 0;
      const ctx = makeCtx({
        cases: { get: () => Promise.resolve(c.caseFile) },
        loadWholeCaseSources: () =>
          Promise.resolve([{ n: 1, type: "document" as const, label: "piece-1.pdf", documentId: "d1", snippet: c.piece, score: 1 }]),
        remoteLegalSearch: remote,
      });
      const started = Date.now();
      const r = await handleChatCompletions(
        {
          model: "praxia-local",
          messages: [
            {
              role: "user",
              content: `Le client du cabinet est ${c.caseFile.client_name} ; la partie adverse est ${c.caseFile.opposing_party}.\n\nAnalyse les forces et les points d'attention du dossier.`,
            },
          ],
          praxia_case_id: c.caseFile.id,
          praxia_whole_case: true,
        },
        "valid-token",
        ctx,
      );
      const body = (r as { body: { praxia_sources?: PraxiaSource[]; choices: Array<{ message: { content: string } }> } }).body;
      const legal = (body.praxia_sources ?? []).filter((s) => s.type === "legal");
      report(
        [
          `=== ${c.name} (${Date.now() - started} ms) ===`,
          ...(sent.length > 0 ? sent.map((line) => `envoyé : ${line}`) : ["envoyé : RIEN"]),
          ...legal.map((s) => `  [${s.n}] ${s.label} (${s.snippet.length} caractères)\n      ${s.url ?? "(sans adresse)"}\n      ${s.snippet.slice(0, 110).replace(/\s+/g, " ")}…`),
          legal.length === 0 ? `  aucun texte ; fin du texte généré : ${body.choices[0]!.message.content.slice(-140)}` : "",
        ].join("\n"),
      );

      // Une recherche, puis au plus trois lectures d'article entier : seul l'identifiant rendu par le serveur part.
      expect(sent.length).toBeGreaterThanOrEqual(1);
      expect(sent.length).toBeLessThanOrEqual(4);
      expect(sent[0]).toMatch(/^POST \/v1\/search /);
      for (const line of sent.slice(1)) expect(line).toMatch(/^GET \/v1\/document\/[A-Za-z0-9:%-]+ $/);
      for (const line of sent) for (const re of c.forbidden) expect(line, `${c.name} ${String(re)}`).not.toMatch(re);
      for (const re of c.forbidden) expect(sent[0], `${c.name} ${String(re)}`).not.toMatch(re);
      expect(legal.length).toBeGreaterThan(0);
      for (const s of legal) expect(s.url).toMatch(/^https:\/\//);
    }
  }, 180_000);
});
