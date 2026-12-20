// Démarrage du mode aperçu (chargé uniquement par `amorcage.ts`, après les trois conditions).
// Installe le faux pont `window.praxia`, le faux serveur local (interception de `fetch`), prépare l'état navigateur
// du scénario (accueil à faire ou non, thème), expose `window.__apercu` et `window.__apercuControle()`, puis, une
// fois l'app rendue, le panneau flottant et le pilote d'étape (`&etape=`).

import type { PraxiaBridge as PontRenderer } from "../praxia-bridge.d";
import { etatsAttendus, lireScenario, type Scenario } from "./scenarios";
import { creerPontSimule, envelopperPont, type EtatPoste, type JournalNonSimule, type OptionsPont } from "./pont-simule";
import { installerHttpSimule, type JournalHttp } from "./http-simule";
import { controlerMiseEnPage, type ResultatControle } from "./controle-mise-en-page";
import { allerAEtape, resoudreEtape, type ResultatPilote } from "./pilote-accueil";
import { monterPanneau } from "./panneau";
import { APERCU_CLES } from "./cles-essai";
import { isOnlineProviderId } from "@praxia/model-selector/public";

/** Chaîne sentinelle : sa présence dans un bundle de production prouverait une fuite du simulateur. */
export const SENTINELLE_APERCU = "PRAXIA-APERCU-SIMULATEUR-NE-DOIT-PAS-ETRE-EN-PRODUCTION";

export interface ApercuGlobal {
  sentinelle: string;
  scenario: Scenario;
  etat: EtatPoste;
  journal: { pont: JournalNonSimule; http: JournalHttp };
  allerAEtape(etape: string): Promise<ResultatPilote>;
  verrouiller(): void;
}

declare global {
  interface Window {
    __apercu?: ApercuGlobal;
    __apercuControle?: () => ResultatControle;
  }
}

export function demarrerApercu(options: OptionsPont & { panneau?: boolean } = {}): ApercuGlobal {
  const params = new URLSearchParams(window.location.search);
  const scenario = lireScenario(window.location.search);

  // État navigateur du scénario, posé AVANT le premier rendu (même origine que l'aperçu seulement).
  try {
    if (scenario.baseInitialisee) window.localStorage.setItem("praxia.onboarded", "1");
    else window.localStorage.removeItem("praxia.onboarded");
    const theme = params.get("theme");
    if (theme === "sombre" || theme === "dark") window.localStorage.setItem("praxia-theme", "dark");
    if (theme === "clair" || theme === "light") window.localStorage.setItem("praxia-theme", "light");
  } catch {
    /* stockage indisponible : l'aperçu fonctionne quand même */
  }

  const { pont, etat, verrouiller } = creerPontSimule(scenario, options);
  const journalPont: JournalNonSimule = { appels: [] };
  window.praxia = envelopperPont(pont, journalPont) as unknown as PontRenderer;
  const journalHttp = installerHttpSimule(window);

  const global: ApercuGlobal = {
    sentinelle: SENTINELLE_APERCU,
    scenario,
    etat,
    journal: { pont: journalPont, http: journalHttp },
    allerAEtape: (e) => {
      const cible = resoudreEtape(e);
      if (!cible) return Promise.resolve({ atteinte: false, etape: null, blocage: `Étape inconnue : ${e}` });
      // `&cle=valide` (étape Modèle en ligne) : clé d'essai déjà testée ; Mistral par défaut, `&fournisseur=<id>` sinon
      // (openrouter, scaleway, ovhcloud, infomaniak, openai).
      const demande = params.get("fournisseur");
      const cleValide = params.get("cle") === "valide" ? (isOnlineProviderId(demande) ? demande : "mistral") : undefined;
      return allerAEtape(cible, {
        modele: scenario.modele,
        choisirDossier: scenario.alertes.length > 0,
        licenceValide: scenario.licenceValide,
        ...(cleValide ? { cleValide } : {}),
      });
    },
    verrouiller,
  };
  window.__apercu = global;
  // Bandeau « Simulation » du panneau En ligne : clé d'essai et clé refusée (fictives).
  window.__praxiaApercuCles = APERCU_CLES;
  window.__apercuControle = () =>
    controlerMiseEnPage(window, etatsAttendus(scenario, document.querySelector("[data-step]")?.getAttribute("data-step") ?? null));
  console.info(`[aperçu] mode aperçu actif — scénario « ${scenario.nom} » : ${scenario.description} (données fictives, aucun appel réseau sortant)`);

  // `&prod=1` : rendu comme en production (sans « Passer » ni « Plus tard », règle `onboardingShortcutsShown`), posé
  // AVANT le pilote : il suit alors le parcours de production (connexion réelle au compte fictif), jamais un raccourci.
  if (params.get("prod") === "1") document.documentElement.dataset.apercuProd = "1";
  const apresRendu = () => {
    if (options.panneau !== false) monterPanneau({ scenario: scenario.nom, verrouiller });
    const etape = params.get("etape");
    if (etape) {
      void global.allerAEtape(etape).then((r) => {
        if (!r.atteinte) {
          console.warn(`[aperçu] étape « ${etape} » non atteinte (actuelle : ${r.etape ?? "aucune"}) : ${r.blocage ?? ""}`);
          return;
        }
        console.info(`[aperçu] étape atteinte : ${r.etape}`);
        // Scénario de refus (espace insuffisant, dossier synchronisé…) : on montre directement le refus.
        if (r.etape === "storage" && scenario.refusStockage !== "aucun") {
          const choisir = document.querySelector<HTMLButtonElement>('[data-testid="storage-choose"]');
          if (choisir && !choisir.disabled) choisir.click();
        }
      });
    }
  };
  if (document.readyState === "complete") setTimeout(apresRendu, 0);
  else window.addEventListener("load", () => setTimeout(apresRendu, 0), { once: true });
  return global;
}
