// Ouverture des liens externes : point de passage UNIQUE vers shell.openExternal.
// Règle : https seulement ; hôte de la liste fixe → ouverture directe ; autre hôte https → boîte native de
// confirmation (Annuler par défaut) ; tout le reste (file:, javascript:, data:, http:, schémas d'app,
// identifiants, port non standard, antislash) → refusé sans ouverture.
import { domainToUnicode } from "node:url";

import { CREATE_KEY_HOSTS, ONLINE_PROVIDERS } from "@praxia/model-selector/public";
import { type BrowserWindow, type HandlerDetails, dialog, shell } from "electron";

export type ExternalUrlClass = "trusted" | "confirm" | "refuse";
export type ExternalOpenResult = "opened" | "canceled" | "refused";

/**
 * Confiance explicite, passée seulement par le processus principal pour une URL qu'il a obtenue ou construite
 * lui-même : jamais par `window.open` ni pour un lien d'une réponse de l'IA.
 * - `stripe-checkout` : URL de Checkout renvoyée par le portail (`praxia:premium-checkout`) ;
 * - `oauth-authorize` : URL d'autorisation OAuth construite par l'app (google-oauth.ts, microsoft-oauth.ts).
 */
export type ExplicitTrust = "stripe-checkout" | "oauth-authorize";

export const EXTERNAL_LINK_PROMPT = "Ouvrir ce lien dans votre navigateur ?";

/** Portail Praxia (compte, facturation). */
const PORTAL_HOSTS = ["praxia.illith.com"] as const;

/**
 * Paiement : de confiance seulement avec `stripe-checkout` (URL renvoyée par le portail, `praxia:premium-checkout`).
 * Ailleurs, un lien Stripe passe par la confirmation. Le portail client Stripe (billing.stripe.com) ne l'est jamais.
 */
const STRIPE_CHECKOUT_HOST = "checkout.stripe.com";

/**
 * OAuth e-mail : de confiance seulement pour l'URL d'autorisation que l'app construit elle-même
 * (chemin exact + `redirect_uri` en boucle locale http). Tout autre lien vers ces hôtes → confirmation.
 */
type OauthClient = "google" | "microsoft";
const OAUTH_AUTHORIZE_RULES: ReadonlyMap<string, { path: string; redirectHosts: readonly string[]; client: OauthClient }> = new Map([
  // electron/email/google-oauth.ts : AUTH_ENDPOINT + redirect_uri http://127.0.0.1:<port>/callback
  ["accounts.google.com", { path: "/o/oauth2/v2/auth", redirectHosts: ["127.0.0.1"], client: "google" }],
  // electron/email/microsoft-oauth.ts : AUTH_ENDPOINT (tenant common) + redirect_uri http://localhost:<port>/
  ["login.microsoftonline.com", { path: "/common/oauth2/v2.0/authorize", redirectHosts: ["localhost"], client: "microsoft" }],
]);

/** Identifiants des clients OAuth de Praxia (lus par le principal) ; absents → aucune URL OAuth de confiance. */
let oauthClientIds: Readonly<Record<OauthClient, () => string | undefined>> = {
  google: () => undefined,
  microsoft: () => undefined,
};

/** Branché par le principal au démarrage : l'URL OAuth n'est de confiance que pour le `client_id` de Praxia. */
export function setOauthClientIds(ids: Readonly<Record<OauthClient, () => string | undefined>>): void {
  oauthClientIds = ids;
}

/**
 * Sources juridiques officielles dont les packs juridiques de l'app écrivent l'URL des documents cités.
 * Hôte exact uniquement (aucun sous-domaine implicite).
 */
const LEGAL_SOURCE_HOSTS = [
  "www.legifrance.gouv.fr", // praxia-legal-pack-builder/src/adapters/fr-legifrance.ts:59, src/france-hierarchy.ts:336
  "www.courdecassation.fr", // praxia-legal-pack-builder/src/france-hierarchy.ts:197, src/server/sources/judilibre-upstream.ts:235
  "eur-lex.europa.eu", // praxia-legal-pack-builder/src/server/sources/eurlex.ts:116, src/server/sources/cjue.ts:117
  "www.conseil-etat.fr", // praxia-legal-knowledge/src/jurisdictions.ts:41
  "bofip.impots.gouv.fr", // praxia-legal-pack-builder/src/server/sources/bofip.ts:130
  "www.service-public.gouv.fr", // praxia-legal-pack-builder/src/server/sources/dila/service-public.ts:70
  "www.journal-officiel.gouv.fr", // praxia-legal-pack-builder/src/server/sources/dila/bocc.ts:76
] as const;

/** Fournisseurs d'IA : hôtes « Créer une clé » et hôtes des réglages de compte des fiches (source unique). */
function providerHosts(): string[] {
  const hosts: string[] = [...CREATE_KEY_HOSTS];
  for (const sheet of Object.values(ONLINE_PROVIDERS)) {
    if (sheet.privacySettingsUrl) hosts.push(new URL(sheet.privacySettingsUrl).hostname);
  }
  return hosts;
}

export const TRUSTED_EXTERNAL_HOSTS: ReadonlySet<string> = new Set([
  ...providerHosts(),
  ...PORTAL_HOSTS,
  ...LEGAL_SOURCE_HOSTS,
]);

// Antislash, blancs et caractères de contrôle : lus différemment selon les analyseurs d'URL → refus.
function hasAmbiguousChars(raw: string): boolean {
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\\" || /\s/.test(ch) || code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function parseHttps(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw === "" || hasAmbiguousChars(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname === "") return null;
  if (url.username !== "" || url.password !== "" || url.port !== "") return null;
  return url;
}

/** Hôte comparé : normalisé par `URL` (minuscules, punycode), un point final retiré. */
function normalizedHost(url: URL): string {
  return url.hostname.endsWith(".") ? url.hostname.slice(0, -1) : url.hostname;
}

function isOurOauthAuthorizeUrl(url: URL, host: string): boolean {
  const rule = OAUTH_AUTHORIZE_RULES.get(host);
  if (!rule || url.pathname !== rule.path) return false;
  const ours = oauthClientIds[rule.client]();
  if (!ours || url.searchParams.get("client_id") !== ours) return false;
  const redirect = url.searchParams.get("redirect_uri");
  if (!redirect) return false;
  try {
    const r = new URL(redirect);
    return r.protocol === "http:" && rule.redirectHosts.includes(r.hostname) && r.username === "" && r.password === "";
  } catch {
    return false;
  }
}

/** Classe pure : comparaison exacte de l'hôte normalisé (aucun sous-domaine implicite). */
export function classifyExternalUrl(raw: string, trust?: ExplicitTrust): ExternalUrlClass {
  const url = parseHttps(raw);
  if (!url) return "refuse";
  const host = normalizedHost(url);
  if (TRUSTED_EXTERNAL_HOSTS.has(host)) return "trusted";
  if (trust === "stripe-checkout" && host === STRIPE_CHECKOUT_HOST) return "trusted";
  if (trust === "oauth-authorize" && isOurOauthAuthorizeUrl(url, host)) return "trusted";
  return "confirm";
}

/** Hôte affiché à l'utilisateur : forme décodée d'un IDN avec la forme ASCII (`xn--…`) à côté. */
export function externalHostLabel(raw: string): string {
  const url = parseHttps(raw);
  if (!url) return "";
  const ascii = url.hostname;
  const unicode = domainToUnicode(ascii);
  return unicode !== "" && unicode !== ascii ? `${unicode} (${ascii})` : ascii;
}

export interface ExternalOpenDeps {
  openExternal: (url: string) => Promise<void>;
  /** Demande à l'utilisateur ; `true` seulement sur « Ouvrir ». */
  confirm: (hostLabel: string) => Promise<boolean>;
}

/** Applique la règle ; ouvre l'URL normalisée (jamais la chaîne brute). */
export async function openExternalUrl(raw: string, deps: ExternalOpenDeps, trust?: ExplicitTrust): Promise<ExternalOpenResult> {
  const kind = classifyExternalUrl(raw, trust);
  if (kind === "refuse") return "refused";
  const href = (parseHttps(raw) as URL).href;
  if (kind === "confirm" && !(await deps.confirm(externalHostLabel(raw)))) return "canceled";
  await deps.openExternal(href);
  return "opened";
}

/** Une boîte de confirmation est affichée : les demandes suivantes sont ignorées (pas de pile de boîtes). */
let confirmShown = false;

/**
 * Ouverture réelle : navigateur du système, boîte native de confirmation rattachée à `parent` s'il existe.
 * `trust` : réservé aux appels du processus principal (cf. `ExplicitTrust`).
 */
export function openExternalSafely(raw: string, parent?: BrowserWindow | null, trust?: ExplicitTrust): Promise<ExternalOpenResult> {
  return openExternalUrl(raw, {
    openExternal: (url) => shell.openExternal(url),
    confirm: async (hostLabel) => {
      if (confirmShown) {
        console.warn(`[external-links] demande ignorée (${hostLabel}) : une boîte de confirmation est déjà ouverte`);
        return false;
      }
      confirmShown = true;
      try {
        const options = {
          type: "question" as const,
          buttons: ["Ouvrir", "Annuler"],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          message: EXTERNAL_LINK_PROMPT,
          detail: `Site : ${hostLabel}\n\nCe site ne fait pas partie des sites reconnus par Praxia.`,
        };
        const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
        return response === 0;
      } finally {
        confirmShown = false;
      }
    },
  }, trust);
}

/** Gestionnaire `setWindowOpenHandler` : jamais de nouvelle fenêtre ; l'ouverture est déléguée à `open`. */
export function createWindowOpenHandler(open: (url: string) => void): (details: HandlerDetails) => { action: "deny" } {
  return ({ url }) => {
    setImmediate(() => open(url));
    return { action: "deny" };
  };
}
