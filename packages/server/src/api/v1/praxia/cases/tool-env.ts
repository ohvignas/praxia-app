/**
 * Environnement donné aux outils tiers lancés par le backend (pdftotext, pdfinfo, pdftoppm, tesseract, docling,
 * markitdown). Ce sont des programmes tiers qui lisent des fichiers venus de l'extérieur.
 *
 * Le backend détient des secrets dans son environnement en mémoire (remis par l'app par le canal IPC, cf. `boot-secrets.ts`) : clé de la base chiffrée (`PRAXIA_DB_KEY`), clé de
 * licence (`PRAXIA_LICENSE_KEY`), jetons internes. Sans filtre, chaque outil les hériterait tous.
 *
 * LISTE BLANCHE STRICTE : seules les variables ci-dessous passent. Une variable inconnue, quel que soit son nom,
 * n'arrive jamais à l'outil ; un secret ajouté demain au backend est donc refusé sans rien changer ici.
 *
 * Chaque entrée a une raison vérifiée dans le code de l'app (`packages/desktop/scripts/provision-document-runtime.mjs`) :
 *  - PATH : les lanceurs sont des scripts `#!/usr/bin/env bash` ; `pdftotext`, `pdfinfo`, `pdftoppm` et `tesseract`
 *    sont cherchés sur le PATH ;
 *  - HOME, USER, LOGNAME : Python et ses bibliothèques y placent leurs caches ;
 *  - TMPDIR : fichiers temporaires des outils ;
 *  - LANG, LC_* : encodage des textes produits ; TZ : dates ;
 *  - DOCLING_* : le lanceur de docling lit `DOCLING_DEVICE` (et pose lui-même `DOCLING_ARTIFACTS_PATH`).
 * Volontairement absentes, parce que l'app ne s'en sert pas : PYTHONPATH, PYTHONHOME, VIRTUAL_ENV (les lanceurs
 * appellent le Python de leur propre environnement), HF_*, TRANSFORMERS_CACHE, TORCH_HOME (les modèles sont livrés
 * avec l'app, hors ligne), et les variables de proxy (les outils ne font aucun appel réseau, et une adresse de proxy
 * peut contenir un mot de passe). N'en ajouter une que sur un besoin constaté.
 */
const ALLOWED_NAMES: ReadonlySet<string> = new Set(["PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "TZ"]);
const ALLOWED_PREFIXES = ["LC_", "DOCLING_"] as const;

export function isAllowedToolVariable(name: string): boolean {
  return ALLOWED_NAMES.has(name) || ALLOWED_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export function toolEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && isAllowedToolVariable(name)) out[name] = value;
  }
  return out;
}
