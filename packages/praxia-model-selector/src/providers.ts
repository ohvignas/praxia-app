// Fiches figées des fournisseurs de modèle en ligne (conception U7, §4.0.1 ; relevé du 2026-11-25, section « FAIT FOI »).
// La politique envoyée au fournisseur se lit sur sa fiche, jamais sur l'égalité d'une URL.
// Règle de l'étiquette de lieu : elle n'existe (`location` non nul) que si l'app IMPOSE l'hôte (ou le tag d'endpoint)
// ET qu'une source officielle, URL et date de lecture dans la fiche, le garantit. Sinon `location: null`.
// Aucune donnée inventée : un champ inconnu reste `null` et son nom figure dans `privacy.unknown`.
// Pur (aucun import Node) : utilisable par le serveur, le principal et le renderer.

/**
 * Identifiants des fournisseurs ayant une fiche : SOURCE UNIQUE (type, schémas zod du serveur, IPC du principal).
 * Anthropic, Gemini et « Autre » viendront en T2/T3 (aucune fiche d'ici là).
 */
export const ONLINE_PROVIDER_IDS = ["mistral", "openrouter", "scaleway", "ovhcloud", "infomaniak", "openai"] as const;

export type OnlineProviderId = (typeof ONLINE_PROVIDER_IDS)[number];

/** Fournisseur d'un moteur en ligne : fiche connue, ou hôte non vérifié (repli env, dev). */
export type OnlineProviderRef = OnlineProviderId | "unverified";

/** Choix proposé à l'accueil et dans Réglages : « local » (rien ne sort du Mac) ou un fournisseur branché. */
export type ProviderChoiceId = "local" | OnlineProviderId;

/**
 * Cases d'accord (textes validés n°10, 11, 12 : cf. renderer/lib/provider-copy.ts).
 * `understood` pour tous ; `openrouter_zdr_only` en plus pour OpenRouter ; `mistral_paid_no_training` en plus pour Mistral.
 */
export const PROVIDER_ACK_IDS = ["understood", "openrouter_zdr_only", "mistral_paid_no_training"] as const;

export type ProviderAckId = (typeof PROVIDER_ACK_IDS)[number];

/** Version des textes d'accord : un accord d'une autre version vaut non-accord. */
export const PROVIDER_ACKS_VERSION = 1;

export interface OnlineProviderPolicy {
  /** En-têtes fixes, génériques, sans aucune donnée utilisateur. */
  headers: Readonly<Record<string, string>>;
  /** OpenRouter seulement : endpoints zéro-rétention (`provider.zdr`). */
  zdr?: true;
  /** OpenRouter seulement : aucune conservation ni entraînement (`provider.data_collection`). */
  dataCollection?: "deny";
}

export interface SourcedFact {
  /** Libellé affiché (court). */
  label: string;
  /** Page officielle qui le garantit. */
  source: string;
  /** Date de lecture (ISO, jour). */
  readAt: string;
}

export interface ProviderPrivacy {
  /** Page officielle lue pour la politique de confidentialité. */
  source: string;
  readAt: string;
  /** Conservation des requêtes, d'après la source ; null = inconnu. */
  retention: string | null;
  /** Usage pour l'entraînement, d'après la source ; null = inconnu. */
  training: string | null;
  /** Champs inconnus à la date de lecture (la fiche le dit, l'interface aussi). */
  unknown: ReadonlyArray<"retention" | "training">;
}

export interface ProviderProductId {
  /** Gabarit FIXE de l'adresse d'appel ; `{product_id}` y est remplacé par l'identifiant validé. */
  baseUrlTemplate: string;
  /** Liste des produits du compte (même hôte), pour proposer l'identifiant une fois la clé saisie. */
  lookupUrl: string;
}

export interface OnlineProviderSheet {
  id: OnlineProviderId;
  displayName: string;
  /** Hôte imposé par l'app (aucune URL saisie). */
  host: string;
  baseUrl: string;
  /** Point d'accès européen optionnel (OpenRouter, compte Business) ; null sinon. */
  euBaseUrl: string | null;
  /**
   * Identifiant de produit du compte, exigé DANS l'adresse (Infomaniak) ; null pour les autres. `baseUrl` n'est alors
   * qu'un préfixe jamais appelé : l'adresse d'appel se lit par `providerBaseUrl`, jamais sur `baseUrl`.
   */
  productId: ProviderProductId | null;
  /** Étiquette de lieu garantie (hôte imposé + source officielle datée) ; null = aucune étiquette. */
  location: SourcedFact | null;
  privacy: ProviderPrivacy;
  /** Lieu de traitement NON garanti : mention à afficher à la place d'une étiquette de lieu ; null sinon. */
  regionNotice: string | null;
  /**
   * « Créer une clé » : `url` = page officielle la plus précise (console, ou à défaut page de doc), toujours en https
   * sur un hôte de `CREATE_KEY_HOSTS` ; `path` = chemin dans la console quand la page n'y mène pas directement.
   */
  createKey: { url: string; path: string | null };
  /** Réglages de confidentialité du compte (case d'accord associée) ; null si aucun. */
  privacySettingsUrl: string | null;
  requiredAcks: readonly ProviderAckId[];
  recommended: boolean;
  /** Chemin d'appel minimal pour « Tester la clé » (relatif à `baseUrl`). */
  keyTestPath: "/models" | "/key";
  policy: OnlineProviderPolicy;
  /** Page officielle lue pour établir l'hôte et l'API. */
  source: string;
  /** Date de lecture de la source (ISO, jour). */
  verifiedAt: string;
}

/** Champs propres à un fournisseur compatible OpenAI ; le reste est commun (cf. `openAiCompatibleSheet`). */
interface OpenAiCompatibleInput {
  id: OnlineProviderId;
  displayName: string;
  baseUrl: string;
  location: SourcedFact | null;
  regionNotice: string | null;
  privacy: ProviderPrivacy;
  createKey: { url: string; path: string | null };
  recommended: boolean;
  source: string;
  verifiedAt: string;
  productId?: ProviderProductId;
}

/**
 * Constructeur unique des fiches compatibles OpenAI (API `/v1/chat/completions` et `/v1/models`) : hôte tiré de
 * `baseUrl`, aucun point d'accès UE, aucune politique propre (aucun en-tête ni champ ajouté), « Tester la clé » par
 * `/models`, seule la case « J'ai compris ».
 */
function openAiCompatibleSheet(input: OpenAiCompatibleInput): OnlineProviderSheet {
  const url = new URL(input.baseUrl);
  if (url.protocol !== "https:") throw new Error(`fiche ${input.id} : adresse non https`);
  return {
    ...input,
    host: url.host,
    euBaseUrl: null,
    productId: input.productId ?? null,
    privacySettingsUrl: null,
    requiredAcks: ["understood"],
    keyTestPath: "/models",
    policy: { headers: {} },
  };
}

const SCALEWAY_SOURCE = "https://raw.githubusercontent.com/scaleway/docs-content/main/pages/generative-apis/quickstart.mdx";
// Page publique de `pages/generative-apis/reference-content/data-privacy.mdx` (docs-content, validée le 2025-10-03),
// lue le 2026-11-25 : « Zero Data Retention Policy » par défaut ; « stored for up to two weeks » dans le seul cas
// d'une erreur HTTP 500 ; activité malveillante : « may store temporarily », sans durée ; pas d'entraînement ; Paris.
const SCALEWAY_PRIVACY = "https://www.scaleway.com/en/docs/generative-apis/reference-content/data-privacy/";
const OVHCLOUD_SOURCE = "https://www.ovhcloud.com/en/public-cloud/ai-endpoints/catalog/";
// Page produit lue le 2026-11-25 : « Zero data retention: We keep only the data required for billing purposes »,
// « Your data is never used to train our models », « hosted and run in the European Union ».
const OVHCLOUD_PRIVACY = "https://www.ovhcloud.com/en/public-cloud/ai-endpoints/";
// Doc lue le 2026-11-26 : `POST /2/ai/{product_id}/openai/v1/chat/completions`, `GET /2/ai/{product_id}/openai/v1/models`,
// `product_id` « REQUIRED integer », `Authorization: Bearer`, et `GET /1/ai` (produits du compte).
const INFOMANIAK_SOURCE = "https://developer.infomaniak.com/docs/api/post/2/ai/%7Bproduct_id%7D/openai/v1/chat/completions";
// Page produit lue le 2026-11-26 : « data centers located in Switzerland », « No queries are stored », « Your queries
// are neither recorded nor used to train models or improve our services ».
const INFOMANIAK_PRIVACY = "https://www.infomaniak.com/en/hosting/ai-services";
const OPENAI_SOURCE = "https://developers.openai.com/api/reference/overview";
// Lu le 2026-11-25 : pas d'entraînement sans accord explicite ; journaux de surveillance des abus gardés jusqu'à 30 jours.
const OPENAI_PRIVACY = "https://developers.openai.com/api/docs/guides/your-data";

export const ONLINE_PROVIDERS: Readonly<Record<OnlineProviderId, OnlineProviderSheet>> = {
  mistral: {
    id: "mistral",
    displayName: "Mistral AI",
    host: "api.eu.mistral.ai",
    baseUrl: "https://api.eu.mistral.ai/v1",
    euBaseUrl: null,
    productId: null,
    // Hôte UE imposé. Source : article d'aide Mistral n° 347629 (traitement UE par défaut), cité par le constat U7
    // du 2026-11-25 ; l'URL est formée sur l'identifiant d'article (à reconfirmer à la main).
    location: { label: "UE/AELE", source: "https://help.mistral.ai/en/articles/347629", readAt: "2026-11-25" },
    privacy: {
      source: "https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training",
      readAt: "2026-11-25",
      // Politique de confidentialité (https://legal.mistral.ai/terms/privacy-policy, lue le 2026-11-26) : « thirty (30)
      // rolling days to monitor abuse (unless zero data retention is activated) » ; ZDR : offre payante seulement
      // (article d'aide n° 347612, lu le même jour).
      retention:
        "Selon ses conditions, 30 jours glissants après la réponse pour surveiller les abus, sauf option « Zero Data Retention » (offre payante).",
      training:
        "En offre gratuite, les données peuvent servir à l'entraînement ; le réglage API se désactive dans admin.mistral.ai › Privacy (distinct de celui de Le Chat).",
      unknown: [],
    },
    regionNotice: null,
    createKey: { url: "https://console.mistral.ai/api-keys", path: null },
    privacySettingsUrl: "https://admin.mistral.ai/",
    requiredAcks: ["understood", "mistral_paid_no_training"],
    recommended: true,
    keyTestPath: "/models",
    policy: { headers: {} },
    source: "https://docs.mistral.ai/api/endpoint/models",
    verifiedAt: "2026-11-25",
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    host: "openrouter.ai",
    baseUrl: "https://openrouter.ai/api/v1",
    euBaseUrl: "https://eu.openrouter.ai/api/v1",
    productId: null,
    // Compte et facturation aux États-Unis ; le lieu dépend du tag d'endpoint imposé par modèle (table des modèles).
    location: null,
    privacy: {
      source: "https://openrouter.ai/docs/guides/features/zdr",
      readAt: "2026-11-25",
      retention:
        "Sans « ZDR only » activé sur le compte, certains hébergeurs peuvent garder les requêtes pour leurs contrôles de sécurité.",
      training: null,
      unknown: ["training"],
    },
    regionNotice: null,
    // Lien donné par https://openrouter.ai/docs/api/reference/authentication (lu le 2026-11-25).
    createKey: { url: "https://openrouter.ai/keys", path: null },
    privacySettingsUrl: "https://openrouter.ai/settings/privacy",
    requiredAcks: ["understood", "openrouter_zdr_only"],
    recommended: false,
    keyTestPath: "/key",
    policy: {
      zdr: true,
      dataCollection: "deny",
      headers: { "HTTP-Referer": "https://praxia.illith.com", "X-Title": "Praxia" },
    },
    source: "https://openrouter.ai/docs/features/provider-routing",
    verifiedAt: "2026-11-25",
  },
  // Relevé moteur 2 du 2026-11-25 (note 20, « Adresses vérifiées »). Pages de console non données par la doc
  // (Scaleway, OVHcloud) : lien vers la page de doc « créer une clé », plus le chemin dans la console.
  scaleway: openAiCompatibleSheet({
    id: "scaleway",
    displayName: "Scaleway",
    baseUrl: "https://api.scaleway.ai/v1",
    location: { label: "Paris (France)", source: SCALEWAY_SOURCE, readAt: "2026-11-25" },
    regionNotice: null,
    privacy: {
      source: SCALEWAY_PRIVACY,
      readAt: "2026-11-25",
      retention:
        "Selon ses conditions, aucune conservation par défaut. Après une erreur HTTP 500, une requête peut être gardée jusqu'à deux semaines ; en cas d'activité malveillante, son contenu peut être stocké temporairement.",
      training: "Les requêtes ne servent pas à l'entraînement.",
      unknown: [],
    },
    // Lien de la quickstart Generative APIs (lue le 2026-11-25) vers la doc IAM.
    createKey: { url: "https://www.scaleway.com/en/docs/iam/how-to/create-api-keys/", path: "Console Scaleway › IAM › Clés d'API" },
    recommended: true,
    source: SCALEWAY_SOURCE,
    verifiedAt: "2026-11-25",
  }),
  ovhcloud: openAiCompatibleSheet({
    id: "ovhcloud",
    displayName: "OVHcloud",
    baseUrl: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1",
    location: { label: "UE", source: OVHCLOUD_PRIVACY, readAt: "2026-11-25" },
    regionNotice: null,
    privacy: {
      source: OVHCLOUD_PRIVACY,
      readAt: "2026-11-25",
      retention: "Selon ses conditions, aucune conservation, hors données nécessaires à la facturation.",
      training: "Les requêtes ne servent pas à l'entraînement.",
      unknown: [],
    },
    // La doc ne donne pas d'URL directe : page « Getting started » (création de la clé), plus le chemin dans la console.
    createKey: {
      url: "https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started",
      path: "Console OVHcloud › Public Cloud › votre projet › AI › AI Endpoints › API keys",
    },
    recommended: true,
    source: OVHCLOUD_SOURCE,
    verifiedAt: "2026-11-25",
  }),
  infomaniak: openAiCompatibleSheet({
    id: "infomaniak",
    displayName: "Infomaniak",
    // Préfixe seulement : l'adresse d'appel contient l'identifiant de produit (cf. `providerBaseUrl`).
    baseUrl: "https://api.infomaniak.com/2/ai",
    productId: {
      baseUrlTemplate: "https://api.infomaniak.com/2/ai/{product_id}/openai/v1",
      lookupUrl: "https://api.infomaniak.com/1/ai",
    },
    location: { label: "Suisse", source: INFOMANIAK_PRIVACY, readAt: "2026-11-26" },
    regionNotice: null,
    privacy: {
      source: INFOMANIAK_PRIVACY,
      readAt: "2026-11-26",
      retention: "Selon ses conditions, Infomaniak ne conserve pas les requêtes.",
      training: "Selon ses conditions, les requêtes ne servent pas à l'entraînement.",
      unknown: [],
    },
    // Adresse exacte de la page des jetons non vérifiée (derrière connexion) : accueil du Manager, plus la rubrique.
    createKey: { url: "https://manager.infomaniak.com/", path: "Manager Infomaniak, rubrique API" },
    // Société suisse, hors UE ; sous-traitants non publiés : pas de « Recommandé ».
    recommended: false,
    source: INFOMANIAK_SOURCE,
    verifiedAt: "2026-11-26",
  }),
  openai: openAiCompatibleSheet({
    id: "openai",
    displayName: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    // Société américaine ; le traitement en Europe n'est pas garanti par l'hôte imposé : aucune étiquette.
    location: null,
    regionNotice: "Traitement en Europe non garanti",
    privacy: {
      source: OPENAI_PRIVACY,
      readAt: "2026-11-25",
      retention: "Journaux de surveillance des abus gardés jusqu'à 30 jours.",
      training: "Les requêtes API ne servent pas à l'entraînement par défaut.",
      unknown: [],
    },
    // Lien de https://help.openai.com/en/articles/4936850 (lu le 2026-11-25).
    createKey: { url: "https://platform.openai.com/api-keys", path: null },
    recommended: false,
    source: OPENAI_SOURCE,
    verifiedAt: "2026-11-25",
  }),
};

/**
 * Ordre d'affichage T1 (accueil et Réglages). Une entrée sans fiche n'est pas rendue (aucun bouton mort).
 * OpenAI vient après les fournisseurs UE et OpenRouter, sans « Recommandé » (traitement en Europe non garanti).
 */
export const PROVIDER_CHOICE_ORDER: readonly string[] = ["local", "mistral", "scaleway", "ovhcloud", "infomaniak", "openrouter", "openai"];

/** Seuls hôtes permis pour un lien « Créer une clé » (ouvert dans le navigateur du système). */
export const CREATE_KEY_HOSTS = [
  "console.mistral.ai",
  "openrouter.ai",
  "www.scaleway.com",
  "docs.ovhcloud.com",
  "manager.infomaniak.com",
  "platform.openai.com",
] as const;

/** Lien « Créer une clé » permis : https, hôte de `CREATE_KEY_HOSTS` exactement, sans identifiants ni port. */
export function isAllowedCreateKeyUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (CREATE_KEY_HOSTS as readonly string[]).includes(url.hostname)
  );
}

export interface ProviderChoice {
  id: ProviderChoiceId;
  /** null pour « local ». */
  sheet: OnlineProviderSheet | null;
}

export function isOnlineProviderId(id: unknown): id is OnlineProviderId {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(ONLINE_PROVIDERS, id);
}

/** Choix dans l'ordre d'affichage, limités au local et aux fournisseurs ayant une fiche. */
export function providerChoices(): ProviderChoice[] {
  return PROVIDER_CHOICE_ORDER.flatMap((id): ProviderChoice[] =>
    id === "local" ? [{ id, sheet: null }] : isOnlineProviderId(id) ? [{ id, sheet: ONLINE_PROVIDERS[id] }] : [],
  );
}

/** Fiche du fournisseur ; inconnu : erreur claire (jamais de repli deviné). */
export function providerSheet(id: OnlineProviderId): OnlineProviderSheet {
  if (!isOnlineProviderId(id)) throw new Error(`fournisseur inconnu (${String(id)}) : aucune fiche, envoi refusé`);
  return ONLINE_PROVIDERS[id];
}

/** Étiquette de lieu garantie, ou null (aucune étiquette n'est alors affichée). */
export function locationLabelOf(id: OnlineProviderId): string | null {
  return providerSheet(id).location?.label ?? null;
}

interface KeyRule {
  max: number;
  prefix: string | null;
  /** Points permis (en plus des lettres, chiffres, « _ » et « - »). */
  dots: boolean;
  /** Forme exigée en plus (ex. UUID) : message de refus fixe, jamais la clé recopiée. */
  shape?: { test: RegExp; problem: string };
}

/**
 * Règle de format par fournisseur, d'après sa doc officielle (lue le 2026-11-25) :
 * - OpenRouter : « sk-or-v1- » + 64 hexadécimaux (https://openrouter.ai/docs/api/reference/authentication) ; on
 *   exige le préfixe « sk-or- » ;
 * - OpenAI : exemple de clé « sk-abc...def » de la référence Admin API (projects/api_keys) ; on exige « sk- » ;
 * - OVHcloud : format non documenté (page Getting started) ; jeton possiblement long à points (JWT) : 4096, points ;
 * - Scaleway : clé secrète = UUID (8-4-4-4-12 hexadécimaux) ;
 * - Infomaniak : format du jeton non documenté (doc lue le 2026-11-26) ; règle générique, longueur seulement ;
 * - Mistral : format non documenté ; règle générique.
 */
const KEY_RULES: Readonly<Record<OnlineProviderId, KeyRule>> = {
  mistral: { max: 200, prefix: null, dots: true },
  openrouter: { max: 200, prefix: "sk-or-", dots: false },
  scaleway: {
    max: 200,
    prefix: null,
    dots: true,
    shape: {
      test: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      problem: "Une clé Scaleway est un identifiant de la forme 8-4-4-4-12 (chiffres et lettres a à f).",
    },
  },
  ovhcloud: { max: 4096, prefix: null, dots: true },
  infomaniak: { max: 400, prefix: null, dots: true },
  openai: { max: 200, prefix: "sk-", dots: false },
};

const MIN_KEY_LENGTH = 20;

/**
 * Problème de format de la clé, en français, ou null si elle est plausible. Message fixe : jamais la clé recopiée.
 * SOURCE UNIQUE (serveur et principal).
 */
export function providerKeyProblem(providerId: OnlineProviderId, key: string): string | null {
  const rule = KEY_RULES[providerSheet(providerId).id];
  const name = providerSheet(providerId).displayName;
  if (key.length < MIN_KEY_LENGTH || key.length > rule.max) return `Une clé ${name} compte de ${MIN_KEY_LENGTH} à ${rule.max} caractères.`;
  if (rule.prefix !== null && !key.startsWith(rule.prefix)) return `Une clé ${name} commence par « ${rule.prefix} ».`;
  if (!(rule.dots ? /^[A-Za-z0-9._-]+$/ : /^[A-Za-z0-9_-]+$/).test(key)) {
    const allowed = rule.dots ? "« . », « _ », « - »" : "« _ », « - »";
    return `La clé ${name} contient un caractère non permis (espace ou signe hors lettres, chiffres, ${allowed}).`;
  }
  if (rule.shape && !rule.shape.test.test(key)) return rule.shape.problem;
  return null;
}

/** Format de clé plausible pour ce fournisseur (cf. `providerKeyProblem`). */
export function isPlausibleProviderKey(providerId: OnlineProviderId, key: string): boolean {
  return providerKeyProblem(providerId, key) === null;
}

/** Cases exigées par la fiche et pas encore cochées (ordre de la fiche). */
export function missingAcks(id: OnlineProviderId, acks: readonly string[]): ProviderAckId[] {
  return providerSheet(id).requiredAcks.filter((a) => !acks.includes(a));
}

/**
 * Forme comparable d'une URL analysée : schéma, hôte en minuscules, port (le port par défaut disparaît à l'analyse),
 * chemin sans slash final. Identifiants, requête ou fragment : pas comparable (null). Invalide : null.
 */
function comparableUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, "")}`;
}

/** Identifiant de produit : entier positif en chiffres ASCII, sans zéro devant, 12 chiffres au plus. */
const PRODUCT_ID_SHAPE = /^[1-9][0-9]{0,11}$/;

/**
 * Problème de l'identifiant de produit, en français, ou null s'il est valide. Message fixe : jamais la valeur recopiée.
 * SOURCE UNIQUE (serveur, principal, interface). Un fournisseur sans identifiant de produit refuse toute valeur.
 */
export function productIdProblem(providerId: OnlineProviderId, productId: unknown): string | null {
  const sheet = providerSheet(providerId);
  if (sheet.productId === null) return "L'identifiant de produit est une option propre à Infomaniak.";
  if (typeof productId !== "string" || !PRODUCT_ID_SHAPE.test(productId)) {
    return `L'identifiant de produit ${sheet.displayName} est un nombre entier (chiffres seulement, 12 au plus).`;
  }
  return null;
}

/**
 * Adresse d'appel du fournisseur : SEUL endroit où elle se construit (jamais `sheet.baseUrl` lu directement).
 * Avec identifiant de produit : valeur validée, placée dans le gabarit FIXE de la fiche, puis adresse revérifiée
 * (https, hôte exact de la fiche, chemin exactement attendu, ni port, ni identifiants, ni requête, ni fragment).
 * Tout écart lève une erreur : aucun appel ne part.
 */
export function providerBaseUrl(providerId: OnlineProviderId, opts: { euEndpoint?: boolean; productId?: string | null } = {}): string {
  const sheet = providerSheet(providerId);
  if (sheet.productId === null) {
    if (opts.productId !== undefined && opts.productId !== null) throw new Error(productIdProblem(providerId, opts.productId) ?? "");
    return opts.euEndpoint && sheet.euBaseUrl ? sheet.euBaseUrl : sheet.baseUrl;
  }
  const problem = productIdProblem(providerId, opts.productId);
  if (problem !== null) throw new Error(problem);
  const productId = opts.productId as string;
  const built = sheet.productId.baseUrlTemplate.replace("{product_id}", productId);
  const expected = new URL(sheet.productId.baseUrlTemplate.replace("{product_id}", "0"));
  const url = new URL(built);
  if (
    url.href !== built ||
    url.protocol !== "https:" ||
    url.host !== sheet.host ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.pathname !== expected.pathname.replace("/0/", `/${productId}/`)
  ) {
    throw new Error(`adresse hors fiche refusée pour ${sheet.displayName} (identifiant de produit)`);
  }
  return built;
}

/** Fiche dont l'un des hôtes figés est `baseUrl` (comparaison sur l'URL analysée) ; sinon « non vérifié ». */
export function onlineProviderForBaseUrl(baseUrl: string): OnlineProviderRef {
  const url = comparableUrl(baseUrl);
  if (url === null) return "unverified";
  const sheet = Object.values(ONLINE_PROVIDERS).find((p) => {
    if (p.productId === null) return comparableUrl(p.baseUrl) === url || (p.euBaseUrl !== null && comparableUrl(p.euBaseUrl) === url);
    // Adresse à identifiant de produit : gabarit de la fiche, identifiant valide à la place de `{product_id}`.
    const [before, after] = p.productId.baseUrlTemplate.split("{product_id}") as [string, string];
    if (!url.startsWith(before) || !url.endsWith(after)) return false;
    const id = url.slice(before.length, url.length - after.length);
    return productIdProblem(p.id, id) === null && comparableUrl(p.productId.baseUrlTemplate.replace("{product_id}", id)) === url;
  });
  return sheet ? sheet.id : "unverified";
}

/** Politique de la fiche ; aucune pour un fournisseur non vérifié ; fournisseur inconnu : erreur claire. */
export function onlineProviderPolicy(ref: OnlineProviderRef): OnlineProviderPolicy | null {
  if (ref === "unverified") return null;
  return providerSheet(ref).policy;
}
