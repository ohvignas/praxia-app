// Charte d'usage / conditions — projet sérieux à faire valider par un avocat
// avant mise en production. Couvre : nature de l'outil, responsabilité du
// professionnel, limites de l'IA, sources, secret professionnel, RGPD, garantie,
// responsabilité, usage conforme, transparence IA et droit applicable.
//
// Le texte est figé par sa version et son empreinte sha256 : toute modification d'un mot change l'empreinte, et
// l'acceptation déjà enregistrée ne vaut plus (l'étape charte revient). Changer le texte = changer CHARTER_VERSION et
// CHARTER_TEXT_SHA256 dans electron/charter-current.ts (partagés avec le principal, qui en juge l'accord).

import { CHARTER_VERSION } from "../../../electron/charter-current";

export { CHARTER_VERSION };
export const CHARTER_DATE = "2026-11-25";

/** Acceptation horodatée de la charte, enregistrée sur ce Mac (jamais une signature au sens d'un prestataire). */
export interface CharterAcceptance {
  readonly name: string;
  /** Horodatage ISO 8601 (UTC). */
  readonly acceptedAt: string;
  readonly version: string;
  /** sha256 hexadécimal du texte canonique (`charterCanonicalText`). */
  readonly textSha256: string;
}

export const CHARTER_SECTIONS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "1. Objet et nature de l'outil",
    body: "Praxia est un logiciel d'assistance fondé sur l'intelligence artificielle, édité par Illith SAS et destiné aux professionnels du droit. Il ne constitue ni un conseil juridique, ni une consultation, ni un substitut au jugement et à la responsabilité du professionnel. Aucune relation de conseil n'est créée par son utilisation.",
  },
  {
    title: "2. Responsabilité du professionnel",
    body: "Vous demeurez seul et pleinement responsable de tout acte, écriture, conclusion, consultation, dépôt ou décision élaboré avec l'aide de Praxia. Vous vous engagez à contrôler et vérifier chaque résultat (texte, raisonnement, référence et citation) avant tout usage professionnel ou communication à un tiers.",
  },
  {
    title: "3. Limites de l'intelligence artificielle",
    body: "Les modèles d'IA peuvent produire des résultats inexacts, incomplets, biaisés ou inventés (notamment des références ou jurisprudences inexistantes). Praxia n'offre aucune garantie d'exactitude, d'exhaustivité, de pertinence ou d'actualité des contenus générés.",
  },
  {
    title: "4. Sources juridiques",
    body: "Les sources (Légifrance, données ouvertes LEGI, Judilibre, etc.) sont fournies à titre informatif. Leur périmètre n'est pas exhaustif et peut présenter un décalage avec l'état du droit en vigueur. Vérifiez systématiquement la source officielle avant tout acte, dépôt ou consultation engageante.",
  },
  {
    title: "5. Secret professionnel et confidentialité",
    body: "Les traitements s'effectuent localement et de façon chiffrée sur votre machine. Vous restez responsable du respect du secret professionnel (article 66-5 de la loi du 31 décembre 1971 et RIN) ainsi que de la protection des informations et données que vous confiez à l'outil.",
  },
  {
    title: "6. Données personnelles (RGPD)",
    body: "Pour les données traitées dans vos affaires, vous (ou votre cabinet) agissez en qualité de responsable de traitement au sens du RGPD. Praxia fonctionne localement et ne transmet pas le contenu de vos affaires à l'éditeur. Il vous appartient d'assurer la conformité de vos traitements.",
  },
  {
    title: "7. Absence de garantie",
    body: "Praxia est fourni « en l'état » et « selon disponibilité », sans garantie d'aptitude à un usage particulier, de continuité de service, d'absence d'erreur ou d'interruption, dans les limites permises par la loi.",
  },
  {
    title: "8. Limitation de responsabilité",
    body: "Dans la limite autorisée par la loi, l'éditeur ne saurait être tenu responsable des dommages directs ou indirects résultant de l'utilisation de l'outil ou de la confiance accordée à ses résultats. Vous garantissez l'éditeur contre les réclamations de tiers liées à votre usage.",
  },
  {
    title: "9. Usage conforme et déontologie",
    body: "Vous vous engagez à un usage licite, conforme aux règles déontologiques de votre profession et à la présente charte. Toute tentative de contournement des protections, tout usage détourné ou contraire au droit est interdit.",
  },
  {
    title: "10. Transparence, évolution et droit applicable",
    body: "Vous reconnaissez interagir avec un système d'intelligence artificielle. La présente charte est régie par le droit français ; les conditions générales d'utilisation complètes sont accessibles dans les Réglages et sur praxia.illith.com. L'éditeur peut faire évoluer la charte ; la poursuite de l'usage vaut acceptation.",
  },
];

/** Texte canonique (titres et corps joints) : la base de l'empreinte sha256. */
export function charterCanonicalText(): string {
  return CHARTER_SECTIONS.map((section) => `${section.title}\n${section.body}`).join("\n\n");
}

export async function charterTextSha256(): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(charterCanonicalText()));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function charterAcceptance(input: { name: string; now: Date }): Promise<CharterAcceptance> {
  return {
    name: input.name.trim(),
    acceptedAt: input.now.toISOString(),
    version: CHARTER_VERSION,
    textSha256: await charterTextSha256(),
  };
}

/** L'acceptation ne vaut que pour la version et le texte actuels. */
export function charterAcceptanceIsCurrent(acceptance: CharterAcceptance | null, currentSha256: string): boolean {
  return acceptance !== null && acceptance.version === CHARTER_VERSION && acceptance.textSha256 === currentSha256;
}

/** Jour en français (JJ/MM/AAAA), dans le fuseau du poste. */
export function formatCharterDay(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Date et heure de l'acceptation (« JJ/MM/AAAA à HH h MM »), dans le fuseau du poste. */
export function formatCharterDate(iso: string): string {
  const [hh, mm] = new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).split(":");
  return `${formatCharterDay(iso)} à ${hh} h ${mm}`;
}

