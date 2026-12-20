// Règles de formulation des fiches de fournisseur d'IA (note 43 du 26/11/2026, secret professionnel).
// Les fiches disent des faits (pays de la société, lieu de traitement s'il est vérifié, conservation déclarée) ;
// elles ne promettent ni conformité ni souveraineté. Ce test échoue si un terme interdit apparaît.
import { describe, expect, it } from "vitest";
import { ONLINE_PROVIDERS } from "@praxia/model-selector/public";

import { ONLINE_COPY } from "../../components/onboarding/onboarding-copy";
import { ONLINE_PROVIDER_CHOICES } from "../online-provider-choices";
import { ACK_COPY, ONLINE_MASKING_NUANCE, ONLINE_WARNING_START, providerWarning, RETENTION_PHRASE_SOURCES, WARNING_TEXTS } from "../provider-copy";

/** Tous les textes des fiches, de l'accueil et des Réglages : `[origine, texte]`. */
function sheetTexts(): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ["ONLINE_WARNING_START", ONLINE_WARNING_START],
    ["ONLINE_MASKING_NUANCE", ONLINE_MASKING_NUANCE],
  ];
  for (const [k, v] of Object.entries(WARNING_TEXTS)) out.push([k, v]);
  for (const [k, v] of Object.entries(ACK_COPY)) out.push([`ack.${k}`, `${v.label} ${v.explanation ?? ""}`]);
  for (const c of ONLINE_PROVIDER_CHOICES) out.push([`carte.${c.key}`, `${c.name} ${c.location} ${c.price?.basis ?? ""}`]);
  for (const [k, v] of Object.entries(ONLINE_COPY)) {
    out.push([`ONLINE_COPY.${k}`, typeof v === "function" ? (v as (...a: unknown[]) => string)("Fournisseur", ["1", "2"]) : String(v)]);
  }
  for (const s of Object.values(ONLINE_PROVIDERS)) {
    out.push([`fiche.${s.id}`, [s.displayName, s.location?.label, s.regionNotice, s.privacy.retention, s.privacy.training, s.createKey.path].filter(Boolean).join(" | ")]);
  }
  for (const [k, v] of Object.entries(RETENTION_PHRASE_SOURCES)) out.push([`source.${k}`, v.phrase]);
  return out;
}

/** Texte normalisé pour la recherche : minuscules, espaces simples. */
const norm = (text: string) => text.toLowerCase().replace(/\s+/g, " ");
const hasAny = (text: string, needles: readonly string[]) => needles.some((n) => norm(text).includes(n));

const FORBIDDEN: Array<[string, readonly string[]]> = [
  ["conformité au secret professionnel", ["conforme au secret professionnel", "respecte le secret professionnel", "compatible avec le secret"]],
  ["validation par une instance", ["validé cnb", "validé par le cnb", "validée par le cnb", "validé par le barreau", "validé cnil", "validé par la cnil", "agréé", "certifié"]],
  ["garantie RGPD", ["garanti rgpd", "garantie rgpd", "conforme rgpd", "conforme au rgpd", "rgpd garanti"]],
  ["SecNumCloud pour un service de modèles", ["secnumcloud"]],
  ["« souverain »", ["souverain"]],
];

/** Phrase qui affirme une absence (ou une limite) de conservation : doit dire que c'est la déclaration du fournisseur. */
const NO_RETENTION = [
  "ne conserve pas",
  "ne conserve rien",
  "ne conserve que",
  "aucune conservation",
  "aucune donnée conservée",
  "aucune donnée n'est conservée",
  "aucune requête conservée",
  "aucune requête stockée",
  "aucune requête n'est stockée",
  "aucune requête n'est conservée",
  "zéro conservation",
  "zéro rétention",
  "ne sont pas conservées",
] as const;
const ATTRIBUTED = ["selon ses conditions", "selon les conditions du fournisseur"] as const;
const claimsNoRetention = (s: string) => hasAny(s.replace(/’/g, "'"), NO_RETENTION);
const attributed = (s: string) => hasAny(s, ATTRIBUTED);
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\s\|\s/).filter((s) => s.trim() !== "");

describe("fiches de fournisseur : termes interdits (note 43)", () => {
  it("inventaire non vide : avertissements, cases, cartes, textes de l'accueil, fiches", () => {
    const texts = sheetTexts();
    expect(texts.length).toBeGreaterThan(40);
    for (const prefix of ["warning.", "ack.", "carte.", "ONLINE_COPY.", "fiche.", "source."]) {
      expect(texts.some(([k]) => k.startsWith(prefix)), prefix).toBe(true);
    }
  });

  it.each(FORBIDDEN)("jamais « %s »", (_name, needles) => {
    const hits = sheetTexts().filter(([, text]) => hasAny(text, needles)).map(([k]) => k);
    expect(hits).toEqual([]);
  });

  it("le test mord : chaque terme interdit est bien reconnu", () => {
    for (const bad of [
      "Service conforme au secret professionnel.",
      "Validé CNB.",
      "Hébergement garanti RGPD.",
      "Cloud conforme RGPD.",
      "Qualifié SecNumCloud.",
      "IA souveraine.",
    ]) {
      expect(FORBIDDEN.some(([, needles]) => hasAny(bad, needles)), bad).toBe(true);
    }
    for (const bad of ["Scaleway ne conserve pas vos requêtes.", "Aucune conservation par défaut.", "Aucune donnée conservée.", "Zéro conservation."]) {
      expect(claimsNoRetention(bad) && !attributed(bad), bad).toBe(true);
    }
  });

  it("« aucune conservation » toujours attribuée : « selon ses conditions » dans la même phrase", () => {
    const hits = sheetTexts().flatMap(([k, text]) =>
      sentences(text)
        .filter((s) => claimsNoRetention(s) && !attributed(s))
        .map((s) => `${k} : ${s}`),
    );
    expect(hits).toEqual([]);
  });

  it("chaque phrase de conservation attribuée a sa source (URL https, date de lecture)", () => {
    for (const key of ["warning.mistral", "warning.scaleway", "warning.ovhcloud", "warning.infomaniak"] as const) {
      const src = RETENTION_PHRASE_SOURCES[key];
      expect(src, key).toBeDefined();
      expect(WARNING_TEXTS[key], key).toContain(src!.phrase);
      expect(src!.url, key).toMatch(/^https:\/\//);
      expect(src!.readAt, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(src!.quote.length, key).toBeGreaterThan(20);
    }
  });
});

describe("fiches de fournisseur : faits exigés (note 43)", () => {
  it("Mistral : conservation de 30 jours par défaut, option sans conservation en offre payante", () => {
    const text = WARNING_TEXTS["warning.mistral"];
    expect(text).toContain(
      "Selon ses conditions, Mistral conserve vos requêtes 30 jours par défaut pour surveiller les abus ; l'option sans conservation (« Zero Data Retention ») n'existe qu'en offre payante.",
    );
    expect(text).not.toContain("Conditions de conservation : voir Mistral.");
    const src = RETENTION_PHRASE_SOURCES["warning.mistral"]!;
    expect(src.url).toBe("https://legal.mistral.ai/terms/privacy-policy");
    expect(src.quote).toMatch(/thirty \(30\) rolling days to monitor abuse \(unless zero data retention is activated\)/);
    expect(ONLINE_PROVIDERS.mistral.privacy.retention).toMatch(/30 jours/);
    expect(ONLINE_PROVIDERS.mistral.privacy.unknown).toEqual([]);
  });

  it("OpenAI : « société américaine », sur la carte et dans le texte", () => {
    expect(WARNING_TEXTS["warning.openai"]).toMatch(/, vers OpenAI, société américaine \(États-Unis\)\. Le traitement en Europe n'est pas garanti\./);
    expect(ONLINE_PROVIDER_CHOICES.find((c) => c.key === "openai")!.location).toBe("société américaine, UE non garantie");
    expect(providerWarning("openai").short).toMatch(/société américaine \(États-Unis\)\. Traitement en Europe non garanti\.$/);
  });

  it("OpenRouter : relais, lieu de traitement variable, jamais présenté comme européen", () => {
    const card = ONLINE_PROVIDER_CHOICES.find((c) => c.key === "openrouter")!;
    // Libellé court (la carte tient sur une ligne) ; « puis l'hébergeur indiqué » est dans l'avertissement.
    expect(card.location).toBe("relais, lieu de traitement variable");
    expect(WARNING_TEXTS["warning.openrouter"]).toMatch(/puis l'hébergeur indiqué/);
    expect(card.flag).toBeNull();
    expect(card.recommended).toBe(false);
    expect(WARNING_TEXTS["warning.openrouter"]).toMatch(/vers OpenRouter \(États-Unis\)/);
  });

  it("Scaleway et OVHcloud : conservation attribuée à leurs conditions", () => {
    expect(WARNING_TEXTS["warning.scaleway"]).toContain("Selon ses conditions, Scaleway ne conserve pas vos requêtes par défaut.");
    expect(WARNING_TEXTS["warning.ovhcloud"]).toContain("Selon ses conditions, OVHcloud ne conserve que les données nécessaires à la facturation.");
  });

  it("une recommandation ne s'appuie jamais sur un fournisseur sans lieu de traitement vérifié", () => {
    for (const c of ONLINE_PROVIDER_CHOICES) {
      if (!c.recommended || c.providerId === null) continue;
      expect(ONLINE_PROVIDERS[c.providerId].location, c.key).not.toBeNull();
    }
  });
});
