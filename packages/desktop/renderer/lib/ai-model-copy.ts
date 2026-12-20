// Textes « où tourne l'IA » : SEUL endroit où vivent les promesses « local ».
// Chaque texte dépend de l'état réel du réglage « Modèle en ligne » :
// - "local"   : réglage connu, l'IA de conversation tourne sur ce Mac ;
// - "online"  : modèle en ligne actif (réglage ou repli dev), chez le fournisseur `provider` (nom de sa fiche ;
//   absent ou null = inconnu, le texte ne nomme alors aucun fournisseur) ;
// - "premium" : Praxia Premium consenti — des traitements d'IA partent, pseudonymisés, vers le
//   serveur souverain de Praxia. Ne JAMAIS affirmer que la conversation de l'assistant y passe
//   (aujourd'hui elle reste servie par l'Ollama local, cf. diagnostic premium-llm-proxy) ;
// - "unknown" : réglage en cours de lecture ou illisible → aucune promesse.
// Garde : renderer/__tests__/ai-location-copy.test.ts interdit ces phrases ailleurs.

export type AiModelStatus = "local" | "online" | "premium" | "unknown";

/** Nom du fournisseur en ligne actif (fiche) ; null ou absent : inconnu. */
export type OnlineProviderName = string | null | undefined;

/** « (Mistral AI) » après « en ligne » ; rien si le fournisseur est inconnu. */
function named(provider: OnlineProviderName): string {
  return provider ? ` (${provider})` : "";
}

/** Destinataire d'un envoi : « à Mistral AI », sinon « au fournisseur du modèle en ligne ». */
function sentTo(provider: OnlineProviderName): string {
  return provider ? `à ${provider}` : "au fournisseur du modèle en ligne";
}

/** Pastille des surfaces de chat (assistant, bibliothèque, affaire). */
export function aiLocationLabel(status: AiModelStatus, provider?: OnlineProviderName): string {
  if (status === "online") return `IA en ligne${named(provider)}`;
  if (status === "local") return "IA locale";
  return "IA";
}

/** Praxia Premium consenti : ce qui part réellement, sans prétendre que la conversation y passe. */
const PREMIUM_ACTIVE =
  "Praxia Premium est activé : des traitements d'IA, qui peuvent porter sur le texte de vos pièces, sont envoyés pseudonymisés au serveur souverain de Praxia, hébergé dans l'UE.";

/** Libellé court de la barre latérale. */
export function sidebarModelLabel(status: AiModelStatus): string {
  if (status === "online") return "Praxia · IA en ligne";
  if (status === "premium") return "Praxia · Premium";
  if (status === "local") return "Praxia · IA locale";
  return "Praxia";
}

/**
 * Phrase sous le badge « Vos dossiers restent sur ce Mac » du tableau de bord (null = rien à affirmer).
 * premiumActive : en ligne ET Premium consenti, des tâches locales (import, échéances, compaction)
 * partent aussi au serveur Praxia — le statut « online » ne doit pas le masquer.
 */
export function dashboardPrivacyLine(
  status: AiModelStatus,
  webSearch: boolean,
  premiumActive = false,
  provider?: OnlineProviderName,
): string | null {
  if (status === "online") {
    const premium = premiumActive ? ` ${PREMIUM_ACTIVE}` : "";
    return `L'assistant utilise un modèle en ligne${named(provider)} : vos questions, les extraits utiles, les e-mails traités par l'assistant, vos notes d'entretien et, pour les analyses et la recherche d'échéances dans les pièces, le texte des pièces quittent ce Mac.${premium} Vos dossiers restent stockés ici.`;
  }
  if (status === "unknown") return null;
  if (status === "premium") {
    const search = webSearch
      ? " Recherche sur internet activée : vos questions de recherche sont aussi envoyées à un service de recherche en ligne."
      : "";
    return `${PREMIUM_ACTIVE}${search} Vos dossiers restent stockés ici.`;
  }
  return webSearch
    ? "Recherche sur internet activée : vos questions de recherche sont envoyées à un service de recherche en ligne. Vos pièces restent sur ce Mac."
    : "L'IA fonctionne sur ce Mac : vos pièces et vos questions ne sont pas envoyées à un service d'IA en ligne.";
}

function onlineActive(provider: OnlineProviderName): string {
  return `Le modèle en ligne${named(provider)} est activé : vos questions et le texte des pièces utiles quittent déjà ce Mac.`;
}

/** Phrase commune aux cartes Premium (Stockage local et Modèle IA) : Premium est optionnel. */
export function premiumOptionalNote(status: AiModelStatus, provider?: OnlineProviderName): string {
  if (status === "online") return `Option payante, désactivée par défaut. ${onlineActive(provider)}`;
  if (status === "premium") return "Option payante, activée sur votre consentement : des traitements d'IA partent, pseudonymisés, vers le serveur Praxia.";
  if (status === "local") return "Option payante, désactivée par défaut : sans elle, rien ne quitte ce Mac.";
  return "Option payante, désactivée par défaut.";
}

/** Description de l'interrupteur de consentement Premium. */
export function premiumConsentDescription(status: AiModelStatus): string {
  const base =
    "Activé, des traitements d'IA, qui peuvent porter sur le texte de vos pièces, sont pseudonymisés (sauf les noms de sociétés) puis envoyés au serveur souverain UE de Praxia.";
  const off = status === "local" ? " Désactivé, tout reste en local." : " Désactivé, rien n'est envoyé au serveur Praxia.";
  return `${base}${off} Révocable à tout moment ; votre consentement d'avocat est requis.`;
}

/** Note sous l'interrupteur Premium (consentement donné ou non). */
export function premiumConsentNote(status: AiModelStatus, consent: boolean, provider?: OnlineProviderName): string {
  if (consent) {
    const back =
      status === "local"
        ? "Désactivez à tout moment pour revenir au 100 % local."
        : "Désactivez à tout moment pour arrêter l'envoi au serveur Praxia.";
    return `Consentement actif. Les données sont pseudonymisées avant tout envoi et hébergées dans l'UE. ${back}`;
  }
  if (status === "local") return "Aucune donnée n'est envoyée : l'IA reste 100 % locale tant que vous n'activez pas ce réglage.";
  if (status === "online") return `Rien n'est envoyé au serveur Praxia tant que vous n'activez pas ce réglage. ${onlineActive(provider)}`;
  return "Rien n'est envoyé au serveur Praxia tant que vous n'activez pas ce réglage.";
}

/** Accroche de la carte Praxia Premium (Réglages › Stockage). */
export function storagePremiumIntro(status: AiModelStatus, provider?: OnlineProviderName): string {
  const tail = "Premium ajoute, sur votre consentement, un coffre chiffré dans le cloud et un modèle d'IA souverain.";
  if (status === "local") return `Par défaut, Praxia fonctionne 100 % en local : rien ne quitte votre Mac. ${tail}`;
  if (status === "online") return `${onlineActive(provider)} ${tail}`;
  if (status === "premium") return `${PREMIUM_ACTIVE} ${tail}`;
  return `Par défaut, Praxia fonctionne sur ce Mac. ${tail}`;
}

/** Pastille courte d'état (en-tête du panneau assistant). */
export function aiStatusChip(status: AiModelStatus): string {
  if (status === "online") return "En ligne";
  if (status === "local") return "Local";
  return "IA";
}

/** Infobulle du point d'état du modèle (panneau assistant, barre latérale). */
export function modelStatusTitle(
  status: AiModelStatus,
  local: { available: boolean; loading: boolean },
  provider?: OnlineProviderName,
): string {
  if (status === "online") return `Modèle en ligne${named(provider)} actif`;
  if (local.available) return "Modèle local disponible";
  return local.loading ? "Modèle local : vérification…" : "Modèle local indisponible";
}

/** Réglages › Stockage : description des modèles installés. */
export function installedModelsDescription(status: AiModelStatus, provider?: OnlineProviderName): string {
  if (status === "local") return "Les modèles d'IA utilisés en local : la conversation et la recherche dans vos pièces.";
  if (status === "online") {
    return `Les modèles d'IA installés sur ce Mac : la recherche dans vos pièces. La conversation passe par le modèle en ligne${named(provider)}.`;
  }
  return "Les modèles d'IA installés sur ce Mac.";
}

/** Réglages › MCP : description de l'interrupteur « Assistant Praxia intégré ». */
export function internalAssistantDescription(status: AiModelStatus, provider?: OnlineProviderName): string {
  if (status === "local") return "Permet à l'assistant dans Praxia de consulter vos affaires (sur ce Mac, sans anonymisation).";
  if (status === "online") {
    return `Permet à l'assistant dans Praxia de consulter vos affaires. Modèle en ligne activé : ce qu'il consulte est envoyé ${sentTo(provider)}, après masquage des noms de personnes.`;
  }
  return "Permet à l'assistant dans Praxia de consulter vos affaires, sans anonymisation.";
}

/** Réglages › MCP : confirmation après activation de l'assistant intégré. */
export function internalAssistantEnabledNotice(status: AiModelStatus, provider?: OnlineProviderName): string {
  if (status === "local") return "L'assistant intégré pourra consulter vos affaires (sur ce Mac uniquement).";
  if (status === "online") {
    return `L'assistant intégré pourra consulter vos affaires. Modèle en ligne activé : ce qu'il consulte est envoyé ${sentTo(provider)}.`;
  }
  return "L'assistant intégré pourra consulter vos affaires.";
}

/** Une phrase simple : qui est OpenRouter (mot jugé bloquant par les avocates testées). */
export const OPENROUTER_EXPLAINER =
  "OpenRouter est un service en ligne, basé aux États-Unis, qui transmet vos demandes au fournisseur du modèle d'IA choisi et vous renvoie sa réponse.";

/** Réglages › Modèle en ligne : le consentement donné porte sur un texte antérieur (I-1). */
export const ONLINE_CONSENT_OUTDATED =
  "Le texte du consentement a changé : il couvre désormais vos notes d'entretien et la recherche d'échéances dans les pièces. Relisez-le et cochez la case pour réactiver le modèle en ligne. En attendant, l'assistant utilise l'IA de ce Mac.";

/** Sous le bouton « Proposer depuis les pièces » quand le modèle en ligne est actif. */
export const DEADLINE_SUGGEST_ONLINE_NOTE = "Lecture des pièces par le modèle en ligne.";

/** Badge court de la carte « Modèle en ligne » quand l'IA effective est en ligne sans le réglage. */
export const DEV_ONLINE_BADGE = "Actif (configuration de développement)";

/**
 * État réel de la carte « Modèle en ligne » quand il diffère du réglage : réglage local mais
 * moteur effectif en ligne (repli de l'environnement de développement, sans consentement donné
 * dans Réglages). null quand le réglage et le moteur effectif disent la même chose.
 */
export function onlineModelStateLine(
  view: { mode: "local" | "online"; effective: "local" | "online" },
  provider?: OnlineProviderName,
): string | null {
  if (view.effective !== "online" || view.mode === "online") return null;
  const to = provider ?? "le fournisseur du modèle en ligne";
  return `Modèle en ligne actif (configuration de développement) : cet environnement de test l'active sans passer par ce réglage. Vos questions et les extraits utiles partent déjà vers ${to}. L'interrupteur à droite montre votre propre choix, pas encore donné.`;
}

/** Sous-titre de la page Réglages › Modèle IA. */
export function modelPageDescription(status: AiModelStatus, provider?: OnlineProviderName): string {
  if (status === "local") {
    return "Par défaut, l'IA tourne sur ce Mac. Vous pouvez activer un modèle en ligne avec la clé de votre fournisseur, ou passer au cloud souverain Premium pour des modèles plus puissants.";
  }
  if (status === "online") {
    return `L'assistant utilise en ce moment un modèle en ligne${named(provider)}. La recherche dans vos pièces se fait toujours sur ce Mac. Vous pouvez aussi passer au cloud souverain Premium pour des modèles plus puissants.`;
  }
  if (status === "premium") return `${PREMIUM_ACTIVE} La recherche dans vos pièces se fait toujours sur ce Mac.`;
  return "Choisissez où tourne l'assistant : sur ce Mac ou avec un modèle en ligne (la clé de votre fournisseur). Praxia Premium ajoute un cloud souverain.";
}

/** Accroche du bloc « Besoin de plus de puissance ? » (Réglages › Modèle IA). */
export function premiumIntro(status: AiModelStatus): string {
  const tail = "Pour les affaires les plus lourdes, Praxia Premium ajoute des modèles bien plus puissants, hébergés dans un cloud souverain.";
  return status === "local" ? `Le local couvre la grande majorité des tâches. ${tail}` : tail;
}

export type PrivacyBadge = {
  kind: "storage" | "online" | "premium";
  tone: "success" | "muted" | "warning";
  label: string;
  /** Explication affichée en infobulle (au survol et au focus clavier). */
  hint?: string;
};

/**
 * Badges de confidentialité du tableau de bord. En ligne, le badge vert « restent sur ce Mac »
 * se lisait comme une promesse à côté d'une phrase « quittent ce Mac » (UX-13) : on sépare le
 * stockage (neutre) du traitement (en ligne, orange).
 */
export function dashboardPrivacyBadges(status: AiModelStatus, premiumActive = false, provider?: OnlineProviderName): PrivacyBadge[] {
  const storage: PrivacyBadge = { kind: "storage", tone: "muted", label: "Stockage : ce Mac" };
  const premium: PrivacyBadge = { kind: "premium", tone: "warning", label: "Praxia Premium (serveur UE)" };
  if (status === "online") {
    const label = aiLocationLabel("online", provider);
    // L'explication ne vaut que pour OpenRouter (intermédiaire) ; aucune pour les autres fournisseurs.
    const online: PrivacyBadge =
      provider === "OpenRouter" ? { kind: "online", tone: "warning", label, hint: OPENROUTER_EXPLAINER } : { kind: "online", tone: "warning", label };
    return premiumActive ? [storage, online, premium] : [storage, online];
  }
  if (status === "premium") return [storage, premium];
  return [{ kind: "storage", tone: "success", label: "Vos dossiers restent sur ce Mac" }];
}

/** Réglages › MCP : encadré « anonymisation automatique ». */
export function mcpAnonymizationNote(status: AiModelStatus, provider?: OnlineProviderName): string {
  const base =
    "Par mesure de confidentialité, Praxia masque les noms, emails, téléphones et autres données personnelles avant toute transmission via le connecteur MCP.";
  if (status === "local") return `${base} Vos dossiers ne quittent jamais ce Mac.`;
  if (status === "online") {
    return `${base} Vos dossiers restent stockés sur ce Mac ; avec le modèle en ligne activé, ce que l'assistant intégré consulte est envoyé ${sentTo(provider)}, après masquage des noms de personnes.`;
  }
  return `${base} Vos dossiers restent stockés sur ce Mac.`;
}

/** Message après un enregistrement du modèle en ligne : dit ce qui tourne réellement ensuite. */
export function onlineModelSavedNotice(
  action: "enabled" | "disabled" | "keyRemoved",
  next: { mode: "local" | "online"; effective: "local" | "online" },
): string {
  if (action === "enabled") return "Modèle en ligne activé.";
  const head = action === "keyRemoved" ? "Clé supprimée." : "Modèle en ligne désactivé.";
  if (next.effective === "online") return `${head} ${onlineModelStateLine(next) ?? ""}`.trim();
  return `${head} L'assistant utilise à nouveau l'IA de ce Mac.`;
}
