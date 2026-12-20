// Pilote de l'accueil : `&etape=<nom|numéro>` ouvre l'accueil sur une étape en faisant avancer le VRAI parcours
// (clics sur les vrais boutons, via les attributs `data-step` / `data-testid` de la branche). Aucun fichier de l'accueil
// n'est modifié. Un accès direct (sans rejouer le parcours) demanderait que `OnboardingWizard` accepte un `initialStep`
// quelconque (aujourd'hui : seulement "recovery") — voir docs/dev/apercu-navigateur.md.

import { CLES_ESSAI } from "./cles-essai";
import type { OnlineProviderId } from "@praxia/model-selector/public";

export const ETAPES_ACCUEIL = [
  "welcome",
  "account",
  "usage-mode",
  "model",
  "storage",
  "pack",
  "recovery",
  "charter",
  "ready",
] as const;
export type EtapeAccueil = (typeof ETAPES_ACCUEIL)[number];

const ALIAS: Record<string, EtapeAccueil> = {
  bienvenue: "welcome",
  compte: "account",
  mode: "usage-mode",
  modele: "model",
  stockage: "storage",
  bibliotheque: "pack",
  phrase: "recovery",
  charte: "charter",
  pret: "ready",
};

/** `3`, `model`, `modele` → "model" ; inconnu → null. Les numéros suivent l'ordre de la barre latérale (1 = Bienvenue). */
export function resoudreEtape(valeur: string | null): EtapeAccueil | null {
  if (!valeur) return null;
  const v = valeur.trim().toLowerCase();
  const n = Number(v);
  if (Number.isInteger(n) && n >= 1 && n <= ETAPES_ACCUEIL.length) return ETAPES_ACCUEIL[n - 1]!;
  if ((ETAPES_ACCUEIL as readonly string[]).includes(v)) return v as EtapeAccueil;
  return ALIAS[v] ?? null;
}

export interface ResultatPilote {
  atteinte: boolean;
  etape: string | null;
  /** Raison lisible quand l'étape n'a pas pu être atteinte (ex. emplacement refusé par le scénario). */
  blocage?: string;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function attendreQue<T>(lire: () => T | null | undefined | false, delaiMs = 6000): Promise<T | null> {
  const fin = Date.now() + delaiMs;
  while (Date.now() < fin) {
    const v = lire();
    if (v) return v;
    await pause(40);
  }
  return null;
}

const etapeCourante = (doc: Document) => doc.querySelector("[data-step]")?.getAttribute("data-step") ?? null;

function bouton(doc: Document, texte: string | RegExp, racine: ParentNode = doc): HTMLButtonElement | null {
  const tous = Array.from(racine.querySelectorAll<HTMLButtonElement>("button"));
  return tous.find((b) => (typeof texte === "string" ? b.textContent?.trim() === texte : texte.test(b.textContent ?? ""))) ?? null;
}

function cocher(doc: Document, id: string) {
  const c = doc.getElementById(id) as HTMLInputElement | null;
  if (c && !c.checked) c.click();
}

type Fournisseur = OnlineProviderId;

/** Mode « En ligne » simulé : fournisseur choisi, clé d'essai acceptée, cases cochées, premier modèle de la liste. */
async function configurerEnLigne(doc: Document, fournisseur: Fournisseur = "mistral"): Promise<void> {
  (await attendreQue(() => doc.querySelector<HTMLElement>(`[data-testid="online-provider-${fournisseur}"]`)))?.click();
  const champ = await attendreQue(() => doc.querySelector<HTMLInputElement>('[data-testid="online-key"]'));
  if (!champ) return;
  const vue = doc.defaultView;
  const poser = vue ? Object.getOwnPropertyDescriptor(vue.HTMLInputElement.prototype, "value")?.set : undefined;
  poser?.call(champ, CLES_ESSAI[fournisseur]);
  champ.dispatchEvent(new Event("input", { bubbles: true }));
  await pause(50);
  for (const c of Array.from(doc.querySelectorAll<HTMLInputElement>('[data-testid^="online-ack-"]'))) if (!c.checked) c.click();
  doc.querySelector<HTMLElement>('[data-testid="online-test"]')?.click();
  (await attendreQue(() => doc.querySelector<HTMLElement>('[data-testid^="online-model-"]')))?.click();
  await attendreQue(() => doc.querySelector('[data-testid^="online-model-"][aria-checked="true"]'));
}

/** Remplit un champ du formulaire comme une saisie (React lit l'événement `input`). */
function saisir(doc: Document, id: string, valeur: string) {
  const champ = doc.getElementById(id) as HTMLInputElement | null;
  const vue = doc.defaultView;
  const poser = vue ? Object.getOwnPropertyDescriptor(vue.HTMLInputElement.prototype, "value")?.set : undefined;
  if (!champ) return;
  poser?.call(champ, valeur);
  champ.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Fait avancer l'accueil jusqu'à `cible`. `modele` : chemin choisi à l'étape Modèle. `licenceValide` : compte du
 * scénario, utilisé quand « Passer » n'existe pas (aperçu `&prod=1`, comme en production) : le pilote se connecte
 * alors pour de bon, et un compte sans licence s'arrête à l'étape Compte, comme dans l'app.
 */
export async function allerAEtape(
  cible: EtapeAccueil,
  options: {
    modele?: "local" | "en-ligne";
    choisirDossier?: boolean;
    doc?: Document;
    cleValide?: Fournisseur;
    licenceValide?: boolean;
  } = {},
): Promise<ResultatPilote> {
  const doc = options.doc ?? document;
  if (!(await attendreQue(() => etapeCourante(doc)))) {
    return { atteinte: false, etape: null, blocage: "L'accueil n'est pas affiché (scénario base-existante ?)." };
  }
  for (let tour = 0; tour < 40; tour += 1) {
    const etape = etapeCourante(doc);
    if (etape === cible) {
      // Modèle en ligne : le choisir aussi quand l'étape Modèle est la cible (sinon la capture montre le modèle local).
      if (etape === "model" && options.modele === "en-ligne") {
        doc.querySelector<HTMLElement>('[data-testid="model-location-online"]')?.click();
        await attendreQue(() => doc.querySelector('[data-testid="model-location-online"][aria-pressed="true"]'));
        // `&cle=valide` : clé d'essai testée, liste des modèles affichée.
        if (options.cleValide) await configurerEnLigne(doc, options.cleValide);
      }
      // Stockage + alerte : choisir le dossier pour que l'alerte (iCloud…) s'affiche vraiment.
      if (etape === "storage" && options.choisirDossier && doc.querySelector('[data-testid="storage-empty"]')) {
        doc.querySelector<HTMLButtonElement>('[data-testid="storage-choose"]')?.click();
        await attendreQue(() => !doc.querySelector('[data-testid="storage-empty"]'));
        await attendreQue(() => !doc.body.textContent?.includes("Analyse de l'emplacement…"));
      }
      // Capture seulement une fois le choix de dossier terminé (`storageBusy` faux : plus d'icône de chargement).
      if (etape === "storage") await attendreQue(() => !doc.querySelector('[data-testid="storage-choose"] .animate-spin'));
      return { atteinte: true, etape };
    }
    const pied = doc.querySelector('[data-testid="onboarding-footer"]');
    const suivant = pied ? bouton(doc, /Suivant/, pied) : null;
    switch (etape) {
      case "welcome":
        bouton(doc, "C'est parti")?.click();
        break;
      case "account": {
        // Développement : le raccourci « Passer ». Comme en production (`&prod=1`) : vraie connexion au compte fictif.
        const passer = doc.querySelector<HTMLButtonElement>('[data-testid="onboarding-skip"]');
        if (passer) {
          passer.click();
          break;
        }
        // Adresse fictive ; `sanslicence` donne la réponse « compte sans licence » du faux pont (offre gratuite).
        const adresse = options.licenceValide ? "camille.exemple@cabinet-exemple.invalid" : "camille.sanslicence@cabinet-exemple.invalid";
        saisir(doc, "account-email", adresse);
        saisir(doc, "account-password", "apercu-mot-de-passe-fictif");
        await pause(50);
        (pied ? bouton(doc, /Connecter et activer/, pied) : null)?.click();
        const issue = await attendreQue(
          () => (etapeCourante(doc) !== "account" ? "ok" : doc.querySelector('[data-step="account"] .text-destructive span')?.textContent),
          4000,
        );
        if (issue !== "ok") {
          return { atteinte: false, etape, blocage: `Compte requis, connexion refusée : ${issue ?? "aucune réponse"}` };
        }
        break;
      }
      case "usage-mode": {
        (doc.querySelector('[data-testid="usage-mode-standalone"]') as HTMLElement | null)?.click();
        const continuer = await attendreQue(() => doc.querySelector<HTMLElement>('[data-testid="usage-standalone-continue"]'));
        continuer?.click();
        break;
      }
      case "model": {
        if (options.modele === "en-ligne") {
          (doc.querySelector('[data-testid="model-location-online"]') as HTMLElement | null)?.click();
          await configurerEnLigne(doc);
        }
        await pause(80);
        suivant?.click();
        break;
      }
      case "storage": {
        if (doc.querySelector('[data-testid="storage-empty"]')) {
          doc.querySelector<HTMLButtonElement>('[data-testid="storage-choose"]')?.click();
          const issue = await attendreQue(() =>
            doc.querySelector('[data-step="storage"] .text-destructive span')?.textContent ||
            (!doc.querySelector('[data-testid="storage-empty"]') ? "ok" : null),
          );
          if (issue && issue !== "ok") return { atteinte: false, etape, blocage: `Emplacement refusé : ${issue}` };
        }
        // Analyse de l'emplacement, puis acceptation du risque iCloud éventuelle.
        await attendreQue(() => !doc.body.textContent?.includes("Analyse de l'emplacement…"));
        const risque = doc.querySelector<HTMLInputElement>('[data-step="storage"] input[type="checkbox"]');
        if (risque && !risque.checked) risque.click();
        await pause(80);
        const s = bouton(doc, /Suivant/, doc.querySelector('[data-testid="onboarding-footer"]') ?? doc);
        if (!s || s.disabled) return { atteinte: false, etape, blocage: "« Suivant » est bloqué à l'étape Stockage (espace insuffisant ?)." };
        s.click();
        break;
      }
      case "pack": {
        // Sans licence, l'action du pied s'intitule « Continuer sans bibliothèque ». Modèle sur ce Mac : elle attend que
        // son téléchargement ait démarré (bouton grisé jusque-là), d'où l'attente avant le clic.
        const action = await attendreQue(() => {
          const b = suivant ?? (pied ? bouton(doc, /Continuer sans bibliothèque/, pied) : null);
          return b && !b.disabled ? b : null;
        });
        if (!action) {
          const raison = doc.querySelector('[data-testid="onboarding-blocked-reason"]')?.textContent;
          return { atteinte: false, etape, blocage: `Bibliothèque : action bloquée (${raison ?? "sans raison affichée"})` };
        }
        action.click();
        break;
      }
      case "recovery": {
        await attendreQue(() => doc.querySelector('[data-testid="mnemonic-grid"]') || doc.getElementById("recovery-unavailable-ack"));
        cocher(doc, "recovery-ack");
        cocher(doc, "recovery-unavailable-ack");
        await pause(80);
        bouton(doc, /Suivant/, doc.querySelector('[data-testid="onboarding-footer"]') ?? doc)?.click();
        break;
      }
      case "charter": {
        // Parcours réel : lire jusqu'au bas du document, saisir un nom fictif, « Approuver la charte ».
        if (!doc.querySelector('[data-testid="charter-signature"]')) {
          const volet = doc.querySelector<HTMLElement>('[data-testid="charter-viewer"]');
          if (volet) {
            volet.scrollTop = volet.scrollHeight;
            volet.dispatchEvent(new Event("scroll"));
          }
          const champ = doc.getElementById("charter-name") as HTMLInputElement | null;
          const vue = doc.defaultView;
          const poser = vue ? Object.getOwnPropertyDescriptor(vue.HTMLInputElement.prototype, "value")?.set : undefined;
          if (champ) {
            poser?.call(champ, "Camille Exemple");
            champ.dispatchEvent(new Event("input", { bubbles: true }));
          }
          await pause(80);
          bouton(doc, /Approuver la charte/)?.click();
          if (!(await attendreQue(() => doc.querySelector('[data-testid="charter-signature"]')))) {
            return { atteinte: false, etape, blocage: "La charte n'a pas pu être approuvée." };
          }
        }
        await pause(80);
        bouton(doc, /Suivant/, doc.querySelector('[data-testid="onboarding-footer"]') ?? doc)?.click();
        break;
      }
      default:
        return { atteinte: false, etape, blocage: `Étape inattendue : ${etape ?? "aucune"}` };
    }
    // Attendre le changement d'étape (ou un état stable).
    await attendreQue(() => etapeCourante(doc) !== etape, 3000);
  }
  return { atteinte: false, etape: etapeCourante(doc), blocage: "Trop d'essais." };
}
