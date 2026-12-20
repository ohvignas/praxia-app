// U7 — libellés des fournisseurs en ligne : les 12 textes validés le 25/11, mot pour mot, clé stable par texte.
import { describe, expect, it } from "vitest";
import { ONLINE_PROVIDER_IDS, providerSheet } from "@praxia/model-selector/public";

import {
  ACK_COPY,
  MASKING_NUANCE,
  ONLINE_MASKING_NUANCE,
  ONLINE_WARNING_START,
  RETENTION_PHRASE_SOURCES,
  WARNING_TEXTS,
  fillWarningParams,
  providerWarning,
} from "../provider-copy";

const D =
  "Avec un modèle en ligne, vos questions, les extraits de pièces, les e-mails et notes d'entretien consultés et, pour les analyses, le texte des pièces quittent ce Mac après masquage des noms de personnes";

describe("provider-copy — textes validés", () => {
  it("début commun [D] et phrase de nuance : constantes exactes", () => {
    expect(ONLINE_WARNING_START).toBe(D);
    expect(MASKING_NUANCE).toBe("Le masquage limite les noms transmis ; il ne garantit pas l'absence de toute donnée personnelle.");
    expect(ONLINE_MASKING_NUANCE).toBe(`Les noms de sociétés ne sont pas masqués. ${MASKING_NUANCE}`);
  });

  it("les 10 avertissements, tels quels", () => {
    expect(WARNING_TEXTS).toEqual({
      "warning.mistral": `${D}, vers Mistral AI (France), qui les traite en Europe (UE/AELE). Votre compte et votre facturation Mistral sont gérés hors de cette région ; vos dossiers restent sur ce Mac. Selon ses conditions, Mistral conserve vos requêtes 30 jours par défaut pour surveiller les abus ; l'option sans conservation (« Zero Data Retention ») n'existe qu'en offre payante.`,
      "warning.scaleway": `${D}, vers Scaleway (France), qui les traite à Paris. Selon ses conditions, Scaleway ne conserve pas vos requêtes par défaut. Après une erreur HTTP 500, une requête peut être gardée jusqu'à deux semaines pour corriger le problème ; en cas d'activité malveillante, son contenu peut être stocké temporairement. Vos dossiers restent sur ce Mac.`,
      "warning.ovhcloud": `${D}, vers OVHcloud (France), qui les traite dans l'Union européenne. Selon ses conditions, OVHcloud ne conserve que les données nécessaires à la facturation. Vos dossiers restent sur ce Mac.`,
      "warning.infomaniak": `${D}, vers Infomaniak (Suisse), qui les traite en Suisse. Selon ses conditions, Infomaniak ne conserve pas vos requêtes et ne les utilise pas pour entraîner ses modèles. Infomaniak ne publie pas la liste de ses sous-traitants. Vos dossiers restent sur ce Mac.`,
      "warning.edenai": `${D}, vers Eden AI (Lyon), qui les transmet au fournisseur du modèle choisi. Son point d'accès européen refuse les modèles sans infrastructure en Europe. Vos dossiers restent sur ce Mac.`,
      "warning.openai": `${D}, vers OpenAI, société américaine (États-Unis). Le traitement en Europe n'est pas garanti. Vos dossiers restent sur ce Mac.`,
      "warning.no_eu_processing": `${D}, vers {société} ({pays}). Ce fournisseur ne propose pas de traitement en Europe : il peut avoir lieu hors d'Europe. Vos dossiers restent sur ce Mac.`,
      "warning.other_compatible": `${D}, vers {adresse saisie}. Praxia ne sait pas qui exploite ce service ni où il traite vos données. Vos dossiers restent sur ce Mac.`,
      "warning.openrouter": `${D}, vers OpenRouter (États-Unis) puis l'hébergeur indiqué. Le compte, la facturation et les journaux de sécurité d'OpenRouter sont aux États-Unis ; vos dossiers restent sur ce Mac.`,
      "warning.openrouter_eu": `${D}, vers le point d'accès européen d'OpenRouter puis l'hébergeur indiqué. Le compte, la facturation et les journaux de sécurité d'OpenRouter restent aux États-Unis ; vos dossiers restent sur ce Mac.`,
    });
  });

  it("les 3 cases, tels quels, avec leur lien de réglage", () => {
    expect(ACK_COPY.understood).toEqual({ label: "J'ai compris." });
    expect(ACK_COPY.openrouter_zdr_only).toEqual({
      explanation:
        "Activez « ZDR only » (ne rien conserver) dans les réglages de confidentialité de votre compte OpenRouter : sinon, certains hébergeurs peuvent garder vos requêtes pour leurs contrôles de sécurité.",
      label: "J'ai activé « ZDR only »",
      link: "https://openrouter.ai/settings/privacy",
    });
    expect(ACK_COPY.mistral_paid_no_training).toEqual({
      explanation: "En offre gratuite, Mistral utilise vos données pour entraîner ses modèles.",
      label: "Mon compte Mistral est en offre payante et j'ai désactivé l'entraînement",
      link: "https://admin.mistral.ai/",
    });
  });

  it("aucun marqueur « À REMPLACER »", () => {
    const all = JSON.stringify({ WARNING_TEXTS, ACK_COPY, ONLINE_MASKING_NUANCE });
    expect(all).not.toMatch(/REMPLACER/i);
  });
});

describe("providerWarning — forme à l'écran", () => {
  it("Mistral : proposition courte (qui reçoit, où), texte complet + nuance pour « En savoir plus », cases 10 + 12", () => {
    const w = providerWarning("mistral");
    expect(w.short).toBe(`${D}, vers Mistral AI (France), qui les traite en Europe (UE/AELE).`);
    expect(w.full).toBe(WARNING_TEXTS["warning.mistral"]);
    expect(w.nuance).toBe(ONLINE_MASKING_NUANCE);
    expect(w.ackIds).toEqual(["understood", "mistral_paid_no_training"]);
  });

  it("OpenRouter : cases 10 + 11 ; texte 8 par défaut, texte 9 avec le point d'accès européen", () => {
    expect(providerWarning("openrouter").ackIds).toEqual(["understood", "openrouter_zdr_only"]);
    expect(providerWarning("openrouter").full).toBe(WARNING_TEXTS["warning.openrouter"]);
    expect(providerWarning("openrouter").short).toBe(`${D}, vers OpenRouter (États-Unis) puis l'hébergeur indiqué.`);
    expect(providerWarning("openrouter", { euEndpoint: true }).full).toBe(WARNING_TEXTS["warning.openrouter_eu"]);
  });

  it("n'expose aucun fournisseur non branché", () => {
    expect(() => providerWarning("anthropic" as never)).toThrow();
    expect(() => providerWarning("edenai" as never)).toThrow();
  });

  it("Scaleway, OVHcloud, OpenAI : leur texte validé, la seule case « J'ai compris »", () => {
    for (const id of ["scaleway", "ovhcloud", "openai"] as const) {
      const w = providerWarning(id);
      expect(w.full).toBe(WARNING_TEXTS[`warning.${id}`]);
      expect(w.ackIds).toEqual(["understood"]);
    }
  });

  it("textes 6 et 7 : paramètres {société}, {pays}, {adresse saisie} remplis", () => {
    expect(fillWarningParams(WARNING_TEXTS["warning.no_eu_processing"], { société: "Anthropic", pays: "États-Unis" })).toContain(
      "vers Anthropic (États-Unis). Ce fournisseur",
    );
    expect(fillWarningParams(WARNING_TEXTS["warning.other_compatible"], { "adresse saisie": "https://llm.exemple.fr/v1" })).toContain(
      "vers https://llm.exemple.fr/v1. Praxia ne sait pas",
    );
  });
});

describe("moteur 2, décisions 1 et 5", () => {
  it("OpenAI : la proposition courte porte la mention « Traitement en Europe non garanti »", () => {
    expect(providerWarning("openai").short).toBe(`${D}, vers OpenAI, société américaine (États-Unis). Traitement en Europe non garanti.`);
    for (const id of ["mistral", "scaleway", "ovhcloud", "openrouter"] as const) {
      expect(providerWarning(id).short).not.toMatch(/non garanti/);
    }
  });

  it("toute phrase sur la conservation renvoie à une conservation sourcée et datée dans la fiche", () => {
    for (const id of ONLINE_PROVIDER_IDS) {
      const { full } = providerWarning(id);
      if (!/conserv|ne les garde pas/i.test(full)) continue;
      const p = providerSheet(id).privacy;
      // Conservation inconnue : renvoi au fournisseur, jamais une durée ou une promesse.
      if (p.retention === null) {
        expect(full, id).toContain(`Conditions de conservation : voir ${providerSheet(id).displayName.replace(/ AI$/, "")}.`);
        expect(p.unknown, id).toContain("retention");
        continue;
      }
      expect(p.retention, id).not.toBeNull();
      expect(p.source, id).toMatch(/^https:\/\//);
      expect(p.readAt, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe("lot d4 : conservation, texte fidèle à la source", () => {
  it("Scaleway : « deux semaines » ne vaut que pour l'erreur HTTP 500 ; l'activité malveillante, sans durée", () => {
    const { full } = providerWarning("scaleway");
    const clauses = full.split(/[.;] /);
    const twoWeeks = clauses.filter((c) => /deux semaines/.test(c));
    expect(twoWeeks).toHaveLength(1);
    expect(twoWeeks[0]).toMatch(/erreur HTTP 500/);
    const abuse = clauses.filter((c) => /malveillante/.test(c));
    expect(abuse).toHaveLength(1);
    expect(abuse[0]).toMatch(/temporairement/);
    expect(abuse[0]).not.toMatch(/semaine|jour|mois|heure/);
    expect(full).not.toMatch(/abus\b/);
  });

  it("Mistral : conservation déclarée (30 jours par défaut, option sans conservation en offre payante), jamais un vide", () => {
    expect(providerWarning("mistral").full).toMatch(/Selon ses conditions, Mistral conserve vos requêtes 30 jours par défaut pour surveiller les abus ; .* n'existe qu'en offre payante\.$/);
  });
});

describe("table phrase → source (conservation)", () => {
  it("OVHcloud : traduction fidèle de « Zero data retention: We keep only the data required for billing purposes »", () => {
    const { full } = providerWarning("ovhcloud");
    expect(full).toContain("Selon ses conditions, OVHcloud ne conserve que les données nécessaires à la facturation.");
    expect(full).not.toMatch(/sans les conserver/);
    const src = RETENTION_PHRASE_SOURCES["warning.ovhcloud"]!;
    expect(WARNING_TEXTS["warning.ovhcloud"]).toContain(src.phrase);
    expect(src.quote).toBe("Zero data retention: We keep only the data required for billing purposes");
    expect(src.url).toBe("https://www.ovhcloud.com/en/public-cloud/ai-endpoints/");
    expect(src.readAt).toBe("2026-11-25");
    // Même source que la fiche du fournisseur (une seule vérité).
    expect(providerSheet("ovhcloud").privacy.source).toBe(src.url);
  });

  it("Infomaniak : phrase de conservation « selon ses conditions », même source que la fiche", () => {
    const src = RETENTION_PHRASE_SOURCES["warning.infomaniak"]!;
    expect(src.phrase).toMatch(/^Selon ses conditions, Infomaniak ne conserve pas vos requêtes/);
    expect(src.quote).toBe("Your queries are neither recorded nor used to train models or improve our services.");
    expect(src.readAt).toBe("2026-11-26");
    expect(providerSheet("infomaniak").privacy.source).toBe(src.url);
  });

  it("chaque phrase de la table figure dans son texte, avec une URL https et une date de lecture", () => {
    for (const [key, src] of Object.entries(RETENTION_PHRASE_SOURCES)) {
      if (!src) throw new Error(key);
      expect(WARNING_TEXTS[key as keyof typeof WARNING_TEXTS], key).toContain(src.phrase);
      expect(src.url, key).toMatch(/^https:\/\//);
      expect(src.readAt, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
