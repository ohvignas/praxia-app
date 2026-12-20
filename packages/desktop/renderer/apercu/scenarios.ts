// Scénarios du mode aperçu : chacun fixe l'état initial du faux poste (base existante ou non, réponses du pont,
// santé de la bibliothèque en ligne…). Choisi par `?apercu=1&scenario=<nom>` ; des paramètres d'URL ajustent un point
// précis (voir `lireOptions`). Tout est fictif et en mémoire du navigateur.

import type { EtatAttendu } from "./controle-mise-en-page";
import type { StorageRefusalCode } from "../praxia-bridge.d";

export const NOMS_SCENARIOS = [
  "premiere-installation",
  "base-existante",
  "espace-insuffisant",
  "tout-en-ligne",
  "modele-local",
  "bibliotheque-en-panne",
  "mode-essai",
  "payant-en-ligne",
  "payant-hors-ligne",
  "gratuit",
] as const;
export type NomScenario = (typeof NOMS_SCENARIOS)[number];

/** État de la bibliothèque juridique en ligne (sonde `/health` simulée). `desactivee` : pack local à télécharger. */
export type EtatBibliotheque = "en-ligne" | "demarrage" | "hors-ligne" | "erreur" | "desactivee";
/** Réponse simulée du sélecteur de dossier natif. `aucun` : succès. */
export type RefusStockage = StorageRefusalCode | "annule" | "aucun";
export type TouchId = "succes" | "annule" | "indisponible";
export type AlerteStockage = "cloud-sync" | "filevault-off" | "external-volume";

export interface Scenario {
  nom: NomScenario;
  description: string;
  /** Base déjà initialisée dans le dossier configuré (`getOnboardingState().initialized`) : l'accueil ne s'affiche pas. */
  baseInitialisee: boolean;
  /** Mode données d'essai : emplacement fixé, `chooseStorage` refusé (`trial-profile`). */
  modeEssai: boolean;
  bibliotheque: EtatBibliotheque;
  refusStockage: RefusStockage;
  /** Espace libre (octets) du disque du dossier choisi et du dossier personnel. */
  espaceLibre: number;
  licenceValide: boolean;
  ramGo: number;
  /** Chemin pour le pilote de l'accueil (`&etape=`) : où se trouve le modèle de conversation. */
  modele: "local" | "en-ligne";
  touchId: TouchId;
  alertes: AlerteStockage[];
  /** `&echec=modele` : le premier téléchargement du modèle local échoue (erreur réelle affichée, « Réessayer »). */
  echecModele: boolean;
  /**
   * `&echec=cle-effacement` / `&echec=cle-enregistrement` : la clé Mistral n'a pas pu être effacée (ou enregistrée) ;
   * message et « Réessayer » à l'écran Prêt et dans les réglages. Le premier « Réessayer » réussit.
   */
  echecCle: "clear" | "save" | null;
}

const GO = 1024 ** 3;

const BASE: Omit<Scenario, "nom" | "description"> = {
  baseInitialisee: false,
  modeEssai: false,
  bibliotheque: "en-ligne",
  refusStockage: "aucun",
  espaceLibre: 412 * GO,
  licenceValide: false,
  ramGo: 32,
  modele: "local",
  touchId: "succes",
  alertes: [],
  echecModele: false,
  echecCle: null,
};

export const SCENARIOS: Record<NomScenario, Scenario> = {
  "premiere-installation": {
    ...BASE,
    nom: "premiere-installation",
    description: "Premier lancement : aucune base, aucune licence, bibliothèque en ligne disponible.",
  },
  "base-existante": {
    ...BASE,
    nom: "base-existante",
    description: "Poste déjà configuré : l'accueil ne s'affiche pas, l'app s'ouvre sur le tableau de bord.",
    baseInitialisee: true,
    licenceValide: true,
  },
  "espace-insuffisant": {
    ...BASE,
    nom: "espace-insuffisant",
    description: "Disque presque plein : le dossier choisi est refusé (espace insuffisant, chiffres à l'appui).",
    refusStockage: "insufficient-space",
    espaceLibre: Math.round(3.2 * GO),
  },
  "tout-en-ligne": {
    ...BASE,
    nom: "tout-en-ligne",
    description: "Modèle en ligne et bibliothèque en ligne : rien de lourd à télécharger.",
    modele: "en-ligne",
    licenceValide: true,
  },
  "modele-local": {
    ...BASE,
    nom: "modele-local",
    description: "Modèle sur ce Mac : téléchargement simulé avec progression (écran final).",
    modele: "local",
    licenceValide: true,
    ramGo: 16,
  },
  "bibliotheque-en-panne": {
    ...BASE,
    nom: "bibliotheque-en-panne",
    description: "Service de bibliothèque juridique injoignable (hors ligne), licence active.",
    bibliotheque: "hors-ligne",
    licenceValide: true,
  },
  "mode-essai": {
    ...BASE,
    nom: "mode-essai",
    description: "Données d'essai : emplacement déjà fixé, changement refusé.",
    modeEssai: true,
    refusStockage: "trial-profile",
  },
  "payant-en-ligne": {
    ...BASE,
    nom: "payant-en-ligne",
    description: "Compte payant, bibliothèque en ligne joignable : France cochée, chiffres et bases du service.",
    licenceValide: true,
  },
  "payant-hors-ligne": {
    ...BASE,
    nom: "payant-hors-ligne",
    description: "Compte payant sans réseau : cartes affichées, aucun chiffre, « Liste indisponible hors ligne ».",
    bibliotheque: "hors-ligne",
    licenceValide: true,
  },
  gratuit: {
    ...BASE,
    nom: "gratuit",
    description:
      "Compte gratuit (sans licence) : en production (`&prod=1`), l'étape Compte bloque ; en développement, cartes verrouillées, avantages de l'abonnement, « Continuer sans bibliothèque ».",
    licenceValide: false,
  },
};

const BIBLIO: readonly EtatBibliotheque[] = ["en-ligne", "demarrage", "hors-ligne", "erreur", "desactivee"];
const REFUS: readonly RefusStockage[] = [
  "aucun",
  "annule",
  "insufficient-space",
  "not-writable",
  "cloud-synced",
  "symlink",
  "trial-profile",
];
const TOUCH: readonly TouchId[] = ["succes", "annule", "indisponible"];
const ALERTES: readonly AlerteStockage[] = ["cloud-sync", "filevault-off", "external-volume"];

function parmi<T extends string>(liste: readonly T[], valeur: string | null): T | undefined {
  return valeur !== null && (liste as readonly string[]).includes(valeur) ? (valeur as T) : undefined;
}

/**
 * Scénario demandé par l'URL, avec ses ajustements :
 * `biblio=`, `refus=`, `touchid=`, `licence=valide|absente`, `ram=<Go>`, `libre=<Go>`, `alerte=a,b`, `modele=local|en-ligne`,
 * `echec=modele`.
 * Un nom inconnu retombe sur `premiere-installation` (signalé dans la console).
 */
export function lireScenario(recherche: string): Scenario {
  const p = new URLSearchParams(recherche);
  const demande = p.get("scenario");
  const nom = parmi(NOMS_SCENARIOS, demande) ?? "premiere-installation";
  if (demande !== null && nom !== demande) {
    console.warn(`[aperçu] scénario inconnu « ${demande} » : premiere-installation. Connus : ${NOMS_SCENARIOS.join(", ")}`);
  }
  const s: Scenario = { ...SCENARIOS[nom], alertes: [...SCENARIOS[nom].alertes] };
  const biblio = parmi(BIBLIO, p.get("biblio"));
  if (biblio) s.bibliotheque = biblio;
  const refus = parmi(REFUS, p.get("refus"));
  if (refus) s.refusStockage = refus;
  const touch = parmi(TOUCH, p.get("touchid"));
  if (touch) s.touchId = touch;
  const licence = p.get("licence");
  if (licence === "valide") s.licenceValide = true;
  if (licence === "absente") s.licenceValide = false;
  const ram = Number(p.get("ram"));
  if (Number.isFinite(ram) && ram > 0) s.ramGo = ram;
  const libre = Number(p.get("libre"));
  if (p.get("libre") !== null && Number.isFinite(libre) && libre >= 0) s.espaceLibre = Math.round(libre * GO);
  const modele = p.get("modele");
  if (modele === "local" || modele === "en-ligne") s.modele = modele;
  const alertes = (p.get("alerte") ?? "").split(",").map((a) => parmi(ALERTES, a.trim())).filter((a) => a !== undefined);
  if (alertes.length > 0) s.alertes = alertes;
  if (p.get("echec") === "modele") s.echecModele = true;
  if (p.get("echec") === "cle-effacement") s.echecCle = "clear";
  if (p.get("echec") === "cle-enregistrement") s.echecCle = "save";
  return s;
}

/**
 * Ce que l'écran doit montrer pour ce scénario à cette étape : `__apercuControle()` échoue si l'un manque
 * (un scénario qui « ne prend pas » ne peut plus passer pour un écran sain).
 */
export function etatsAttendus(s: Scenario, etape: string | null): EtatAttendu[] {
  const a: EtatAttendu[] = [];
  if (etape === "ready" && s.echecCle !== null)
    a.push({ nom: "échec de la clé", selecteur: '[data-testid="online-key-failure-mistral"]', texte: s.echecCle === "clear" ? /n'a pas pu être effacée — clé encore présente/ : /n'a pas pu être enregistrée/ });
  if (etape === "storage" && s.alertes.includes("cloud-sync")) a.push({ nom: "alerte iCloud", texte: /iCloud/ });
  if (etape === "storage" && s.refusStockage === "insufficient-space")
    a.push({ nom: "espace insuffisant", selecteur: '[data-testid="onboarding-blocked-reason"]', texte: /[Ee]space insuffisant/ });
  if (etape === "model" && s.modele === "en-ligne")
    a.push({ nom: "modèle en ligne choisi", selecteur: '[data-testid="model-location-online"][aria-pressed="true"]' });
  if (etape === "storage" && s.modeEssai) {
    a.push({ nom: "mode essai : message", selecteur: '[data-testid="storage-trial"]' });
    a.push({ nom: "mode essai : dossier non modifiable", selecteur: '[data-testid="storage-choose"]:disabled' });
  }
  if (etape === "pack" && (s.bibliotheque === "hors-ligne" || s.bibliotheque === "erreur"))
    a.push({ nom: "bibliothèque indisponible", selecteur: '[data-testid="library-unavailable"], [data-testid="pack-bases-offline"]' });
  if (etape === "pack" && s.licenceValide && (s.bibliotheque === "hors-ligne" || s.bibliotheque === "erreur"))
    a.push({ nom: "réessayer, sans « Continuer sans bibliothèque »", selecteur: '[data-testid="onboarding-footer"] [data-testid="pack-retry"]' });
  if (etape === "pack" && s.licenceValide) a.push({ nom: "France cochée", selecteur: '[data-testid="pack-france-toggle"][aria-pressed="true"]' });
  if (etape === "pack" && s.licenceValide && s.bibliotheque === "en-ligne")
    a.push({ nom: "total des documents", selecteur: '[data-testid="pack-total-documents"], [data-testid="library-summary"]' });
  if (etape === "pack" && !s.licenceValide) {
    a.push({ nom: "encart abonnement", selecteur: '[data-testid="pack-subscription"]' });
    a.push({ nom: "continuer sans bibliothèque", texte: /Continuer sans bibliothèque/ });
  }
  return a;
}
