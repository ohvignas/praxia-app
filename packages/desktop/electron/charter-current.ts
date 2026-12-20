// Charte d'usage en vigueur, partagée entre l'interface (charter-content.ts) et le processus principal. Le principal
// ne tient l'accueil pour terminé (et ne démarre les services hors accueil) que si l'acceptation finalisée porte CETTE
// version et CETTE empreinte : une nouvelle charte redemande l'accord.
// Changer un mot du texte = changer CHARTER_VERSION et CHARTER_TEXT_SHA256 (le test charter-current.test.ts le
// vérifie contre le texte affiché).

export const CHARTER_VERSION = "1.0";

/** sha256 hexadécimal du texte canonique de la charte (`charterCanonicalText` côté interface). */
export const CHARTER_TEXT_SHA256 = "9aa7a6ca6eb2c703ca6f819264da5cfaa64085aa720bc3580f0d94ffbec2c171";

export interface CurrentCharter {
  version: string;
  textSha256: string;
}

export const CURRENT_CHARTER: CurrentCharter = { version: CHARTER_VERSION, textSha256: CHARTER_TEXT_SHA256 };
