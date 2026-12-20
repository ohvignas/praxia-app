import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  aiLocationLabel,
  dashboardPrivacyLine,
  premiumConsentDescription,
  premiumConsentNote,
  premiumOptionalNote,
  sidebarModelLabel,
  storagePremiumIntro,
  installedModelsDescription,
  internalAssistantDescription,
  internalAssistantEnabledNotice,
  aiStatusChip,
  modelStatusTitle,
  modelPageDescription,
  premiumIntro,
  dashboardPrivacyBadges,
  mcpAnonymizationNote,
  onlineModelStateLine,
  OPENROUTER_EXPLAINER,
  type AiModelStatus,
} from "@/lib/ai-model-copy";

const ROOT = resolve(__dirname, "..");
// Seul fichier autorisé à porter une promesse « local » : chaque texte y dépend du réglage réel.
const COPY_FILE = "lib/ai-model-copy.ts";
// Onboarding exclu : il tourne avant que le mode en ligne puisse être activé (défaut local).
const SKIP_DIRS = new Set(["__tests__", "node_modules", "onboarding"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP_DIRS.has(name)) return [];
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(full) ? [full] : [];
  });
}

const FILES = ["routes", "components", "lib", "hooks"]
  .flatMap((d) => walk(join(ROOT, d)))
  .filter((f) => relative(ROOT, f) !== COPY_FILE);

/** Promesses « rien ne sort de ce Mac » qui deviennent fausses en mode en ligne. */
const LOCAL_PROMISES: RegExp[] = [
  /rien ne quitte (?:ce|votre) Mac/,
  /rien n'en sort/,
  /100 % locale?\b(?! reste le défaut)/,
  /tout reste en local/,
  /ne sont pas envoyées à un service d'IA en ligne/,
  // Pastille « IA locale » ; pas « modèles d'IA locale » ni la progression « IA locale 42 % ».
  /(?<![dl]')IA locale(?! \$\{)/,
  // E-mails : en ligne, résumé, brouillon et lecture par l'assistant partent aussi (R-OM5).
  /e-mails restent/i,
  /consulter vos affaires \(sur ce Mac uniquement\)/,
  /sur ce Mac, sans anonymisation/,
  /utilisés en local : la conversation/,
  /Modèle local (?:disponible|: vérification|indisponible)/,
  /\/>\s*Local\s*</,
  // Lot 5 (F-2, UX-13) : textes vus en mode en ligne alors qu'ils affirmaient le local.
  /l'IA tourne sur ce Mac/,
  /Le local couvre la grande majorité/,
  /ne quittent jamais ce Mac/,
];

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

describe("promesses « local » : uniquement via lib/ai-model-copy.ts (état réel du réglage)", () => {
  it("scanne bien des fichiers", () => {
    expect(FILES.length).toBeGreaterThan(50);
  });

  it.each(LOCAL_PROMISES.map((re) => [re]))("aucun fichier ne code en dur %s", (re) => {
    const offenders = FILES.filter((f) => re.test(stripComments(readFileSync(f, "utf8")))).map((f) => relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});

describe("textes selon l'état du modèle", () => {
  const promises = (status: AiModelStatus): string[] => [
    aiLocationLabel(status),
    sidebarModelLabel(status),
    dashboardPrivacyLine(status, false) ?? "",
    dashboardPrivacyLine(status, true) ?? "",
    premiumOptionalNote(status),
    premiumConsentDescription(status),
    premiumConsentNote(status, false),
    premiumConsentNote(status, true),
    storagePremiumIntro(status),
    installedModelsDescription(status),
    internalAssistantDescription(status),
    internalAssistantEnabledNotice(status),
    aiStatusChip(status),
    modelPageDescription(status),
    premiumIntro(status),
    mcpAnonymizationNote(status),
    ...dashboardPrivacyBadges(status).map((b) => b.label),
  ];

  it.each<AiModelStatus>(["online", "premium", "unknown"])("%s : aucune promesse « local »", (status) => {
    for (const text of promises(status)) {
      for (const re of LOCAL_PROMISES) expect(text, text).not.toMatch(re);
      expect(text).not.toMatch(/restent sur ce Mac\.$/);
    }
  });

  it("local : textes historiques inchangés", () => {
    expect(aiLocationLabel("local")).toBe("IA locale");
    expect(sidebarModelLabel("local")).toBe("Praxia · IA locale");
    expect(premiumOptionalNote("local")).toBe("Option payante, désactivée par défaut : sans elle, rien ne quitte ce Mac.");
    expect(dashboardPrivacyLine("local", false)).toBe(
      "L'IA fonctionne sur ce Mac : vos pièces et vos questions ne sont pas envoyées à un service d'IA en ligne.",
    );
  });

  it("en ligne : les surfaces nomment le fournisseur actif, « IA en ligne » seul s'il est inconnu", () => {
    expect(aiLocationLabel("online", "Mistral AI")).toBe("IA en ligne (Mistral AI)");
    expect(aiLocationLabel("online", "OpenRouter")).toBe("IA en ligne (OpenRouter)");
    expect(aiLocationLabel("online")).toBe("IA en ligne");
    expect(sidebarModelLabel("online")).toBe("Praxia · IA en ligne");
    expect(premiumOptionalNote("online", "Scaleway")).toMatch(/Le modèle en ligne \(Scaleway\) est activé/);
  });

  it("infobulle d'état : « en ligne » avec le fournisseur actif, jamais « Modèle local disponible »", () => {
    expect(modelStatusTitle("online", { available: true, loading: false }, "OVHcloud")).toBe("Modèle en ligne (OVHcloud) actif");
    expect(modelStatusTitle("online", { available: true, loading: false })).toBe("Modèle en ligne actif");
    expect(modelStatusTitle("local", { available: true, loading: false })).toBe("Modèle local disponible");
    expect(aiStatusChip("online")).toBe("En ligne");
  });

  it("la phrase fausse sur les e-mails est attrapée par la garde ; la formulation vraie passe (R-OM5)", () => {
    const bad = "Vos e-mails restent traités sur ce Mac.";
    const good =
      "Les e-mails que vous faites résumer, auxquels vous faites répondre ou que vous demandez à l'assistant de lire sont aussi envoyés.";
    expect(LOCAL_PROMISES.some((re) => re.test(bad))).toBe(true);
    expect(LOCAL_PROMISES.some((re) => re.test("Le résumé des e-mails restent faits sur ce Mac ;"))).toBe(true);
    expect(LOCAL_PROMISES.some((re) => re.test(good))).toBe(false);
  });

  it("inconnu : rien d'affirmé sur le tableau de bord", () => {
    expect(dashboardPrivacyLine("unknown", false)).toBeNull();
    expect(dashboardPrivacyLine("unknown", true)).toBeNull();
  });
});

describe("lot 5 : Réglages › Modèle IA et tableau de bord disent l'état réel", () => {
  it("local : textes historiques conservés", () => {
    expect(modelPageDescription("local")).toBe(
      "Par défaut, l'IA tourne sur ce Mac. Vous pouvez activer un modèle en ligne avec la clé de votre fournisseur, ou passer au cloud souverain Premium pour des modèles plus puissants.",
    );
    expect(premiumIntro("local")).toMatch(/^Le local couvre la grande majorité des tâches\./);
    expect(mcpAnonymizationNote("local")).toMatch(/Vos dossiers ne quittent jamais ce Mac\.$/);
    expect(dashboardPrivacyBadges("local")).toEqual([{ kind: "storage", tone: "success", label: "Vos dossiers restent sur ce Mac" }]);
  });

  it("en ligne : la page Modèle IA dit que l'assistant utilise le modèle en ligne", () => {
    expect(modelPageDescription("online", "Mistral AI")).toMatch(/^L'assistant utilise en ce moment un modèle en ligne \(Mistral AI\)/);
    expect(modelPageDescription("online")).toMatch(/^L'assistant utilise en ce moment un modèle en ligne\./);
    expect(premiumIntro("online")).not.toMatch(/local/i);
  });

  it("UX-13 en ligne : pas de badge vert rassurant ; stockage local et IA en ligne séparés", () => {
    const badges = dashboardPrivacyBadges("online", false, "OpenRouter");
    expect(badges.some((b) => b.tone === "success")).toBe(false);
    expect(badges).toEqual([
      { kind: "storage", tone: "muted", label: "Stockage : ce Mac" },
      // L'infobulle dit qui est OpenRouter (mot jugé bloquant par les avocates testées).
      { kind: "online", tone: "warning", label: "IA en ligne (OpenRouter)", hint: OPENROUTER_EXPLAINER },
    ]);
    // Autre fournisseur : son nom, sans l'explication propre à OpenRouter.
    expect(dashboardPrivacyBadges("online", false, "Mistral AI")[1]).toEqual({
      kind: "online",
      tone: "warning",
      label: "IA en ligne (Mistral AI)",
    });
  });

  it("MCP en ligne : l'anonymisation est vraie, mais l'assistant intégré envoie au fournisseur actif", () => {
    expect(mcpAnonymizationNote("online", "OpenAI")).toMatch(/est envoyé à OpenAI, après masquage des noms de personnes\./);
    expect(mcpAnonymizationNote("online")).toMatch(/est envoyé au fournisseur du modèle en ligne, après masquage des noms de personnes\./);
    expect(mcpAnonymizationNote("online")).not.toMatch(/ne quittent jamais/);
  });

  it("modèle en ligne : l'assistant intégré envoie après masquage des noms, jamais « sans anonymisation »", () => {
    // Le fetch en ligne masque tous les messages, résultats d'outils compris (server/src/llm/online-pseudonymizer.ts:1-10).
    for (const t of [internalAssistantDescription("online"), mcpAnonymizationNote("online")]) {
      expect(t).not.toMatch(/sans anonymisation/);
      expect(t).toMatch(/après masquage des noms de personnes\./);
    }
  });

  it("F-2 : état du modèle en ligne selon réglage et moteur effectif", () => {
    expect(onlineModelStateLine({ mode: "local", effective: "local" })).toBeNull();
    expect(onlineModelStateLine({ mode: "online", effective: "online" })).toBeNull();
    expect(onlineModelStateLine({ mode: "local", effective: "online" }, "Mistral AI")).toMatch(
      /^Modèle en ligne actif \(configuration de développement\) : .*partent déjà vers Mistral AI\./,
    );
    expect(onlineModelStateLine({ mode: "local", effective: "online" })).toMatch(/partent déjà vers le fournisseur du modèle en ligne\./);
  });

  it("OpenRouter expliqué en une phrase simple", () => {
    expect(OPENROUTER_EXPLAINER).toMatch(/^OpenRouter est un service en ligne/);
  });
});

describe("onlineModelStateLine (UX-17)", () => {
  it("l'interrupteur est « à droite », pas « ci-dessous »", () => {
    const line = onlineModelStateLine({ mode: "local", effective: "online" });
    expect(line).toMatch(/L'interrupteur à droite/);
    expect(line).not.toMatch(/ci-dessous/);
  });
});

describe("B5 : Praxia Premium consenti — aucune promesse « rien ne part », jamais « le chat passe par Premium »", () => {
  const NO_CHAT_CLAIM = /votre question|conversation (?:passe|est envoyée)|chat IA vers/i;

  it("sidebarModelLabel : « Praxia · Premium »", () => {
    expect(sidebarModelLabel("premium")).toBe("Praxia · Premium");
  });

  it("dashboardPrivacyLine : des traitements partent, pseudonymisés, vers le serveur Praxia", () => {
    const line = dashboardPrivacyLine("premium", false) ?? "";
    expect(line).toMatch(/Praxia Premium est activé/);
    expect(line).toMatch(/pseudonymisés/);
    expect(line).not.toMatch(/ne sont pas envoyées/);
    expect(line).not.toMatch(NO_CHAT_CLAIM);
    expect(dashboardPrivacyLine("premium", true)).toMatch(/Recherche sur internet activée/);
  });

  it("dashboardPrivacyBadges : pas de badge vert, stockage neutre + badge Premium orange", () => {
    expect(dashboardPrivacyBadges("premium")).toEqual([
      { kind: "storage", tone: "muted", label: "Stockage : ce Mac" },
      { kind: "premium", tone: "warning", label: "Praxia Premium (serveur UE)" },
    ]);
  });

  it("premiumOptionalNote : activée sur consentement", () => {
    expect(premiumOptionalNote("premium")).toMatch(/^Option payante, activée sur votre consentement/);
  });

  it("premiumConsentDescription : ne dit plus que « votre question » est envoyée", () => {
    for (const st of ["local", "online", "premium", "unknown"] as const) {
      expect(premiumConsentDescription(st)).not.toMatch(NO_CHAT_CLAIM);
    }
  });

  it("storagePremiumIntro : dit que Premium est activé", () => {
    expect(storagePremiumIntro("premium")).toMatch(/^Praxia Premium est activé/);
  });

  it("modelPageDescription : Premium activé ; l'état inconnu ne présente plus Premium comme lieu de l'assistant", () => {
    expect(modelPageDescription("premium")).toMatch(/^Praxia Premium est activé/);
    expect(modelPageDescription("unknown")).not.toMatch(/ou dans le cloud souverain Premium/);
  });
});

describe("online + premium : le statut « online » n'efface pas Premium (tâches locales vers le portail)", () => {
  it("dashboardPrivacyLine : phrase en ligne ET phrase Premium", () => {
    const line = dashboardPrivacyLine("online", false, true, "Scaleway") ?? "";
    expect(line).toMatch(/modèle en ligne \(Scaleway\)/);
    expect(line).toMatch(/Praxia Premium est activé/);
    expect(dashboardPrivacyLine("online", false, false)).not.toMatch(/Premium/);
  });

  it("dashboardPrivacyBadges : badge en ligne ET badge Premium", () => {
    expect(dashboardPrivacyBadges("online", true, "OpenRouter")).toEqual([
      { kind: "storage", tone: "muted", label: "Stockage : ce Mac" },
      { kind: "online", tone: "warning", label: "IA en ligne (OpenRouter)", hint: OPENROUTER_EXPLAINER },
      { kind: "premium", tone: "warning", label: "Praxia Premium (serveur UE)" },
    ]);
    expect(dashboardPrivacyBadges("online", false).map((b) => b.kind)).toEqual(["storage", "online"]);
  });
});

describe("lot d4 : aucun texte ne nomme OpenRouter quand le fournisseur actif est inconnu ou autre", () => {
  const onlineTexts = (provider?: string | null): string[] => [
    aiLocationLabel("online", provider),
    dashboardPrivacyLine("online", false, true, provider) ?? "",
    premiumOptionalNote("online", provider),
    premiumConsentNote("online", false, provider),
    storagePremiumIntro("online", provider),
    modelStatusTitle("online", { available: true, loading: false }, provider),
    installedModelsDescription("online", provider),
    internalAssistantDescription("online", provider),
    internalAssistantEnabledNotice("online", provider),
    onlineModelStateLine({ mode: "local", effective: "online" }, provider) ?? "",
    modelPageDescription("online", provider),
    modelPageDescription("local", provider),
    modelPageDescription("unknown", provider),
    mcpAnonymizationNote("online", provider),
    ...dashboardPrivacyBadges("online", true, provider).flatMap((b) => [b.label, b.hint ?? ""]),
  ];

  it.each([[undefined], [null], ["Mistral AI"], ["Scaleway"], ["OVHcloud"], ["OpenAI"]])("fournisseur %s", (provider) => {
    for (const t of onlineTexts(provider)) expect(t, t).not.toMatch(/openrouter/i);
  });

  it("le nom du fournisseur actif apparaît dans chaque texte qui dit où partent les données", () => {
    for (const t of [
      dashboardPrivacyLine("online", false, false, "OVHcloud") ?? "",
      premiumOptionalNote("online", "OVHcloud"),
      installedModelsDescription("online", "OVHcloud"),
      internalAssistantDescription("online", "OVHcloud"),
      internalAssistantEnabledNotice("online", "OVHcloud"),
      mcpAnonymizationNote("online", "OVHcloud"),
    ]) {
      expect(t, t).toMatch(/OVHcloud/);
    }
  });
});
