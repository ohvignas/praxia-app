// Environnement COMPLET du `spawn` du backend (helpers PURS, aucun import Electron : testables en node).
// Une seule fonction construit tout l'environnement (buildBackendSpawnEnv), à partir des valeurs calculées par main.ts.
// App empaquetée : liste blanche du système (backend-env.ts), jeton legal-api par le seul canal IPC, puis les valeurs
// posées par le principal, outils de documents (docling, markitdown, pdftotext) et sqlite-vec des seules ressources
// embarquées (leurs variables PRAXIA_*_BIN / PRAXIA_SQLITE_VEC_PATH héritées sont ignorées), et enfin le PATH FIXE du
// système (jamais hérité). Développement : environnement inchangé, la surcharge par variable reste possible.

import { backendInheritedEnv, systemPath } from "./backend-env";
import { resolveDocumentRuntimeEnv } from "./document-runtime-env";
import { legalApiTokenEnv } from "./legal-api-token";
import { OAUTH_CLIENT_ID_KEYS } from "./network-destinations";
import { resolveSqliteVecEnv } from "./sqlite-vec-env";

/** Valeurs calculées par le principal (main.ts) et remises au backend. */
export interface BackendExplicitValues {
  port: number;
  /** Ollama local réel (embeddings). */
  realOllamaUrl: string;
  /** Moteur de chat : proxy Premium ou Ollama local. */
  llmBaseUrl: string;
  embedModel: string;
  /** Modèle de chat : premium (cloud) > choix utilisateur persisté > reco RAM. */
  chatModel: string;
  /** Fichier de sélection du modèle, lu à chaud par le backend. */
  chatModelFile: string;
  /** Réglages Premium (consentement) relus par le backend pour l'audit ; vide sans proxy Premium. */
  premiumLlmSettingsFile: string;
  /** Identifiants OAuth publics du build (__PRAXIA_BAKED_OAUTH__). */
  bakedOauth: Readonly<Record<string, string>>;
  /** Toujours posé (vide hors build d'essai) : une valeur héritée ne vaut jamais accord. */
  migrationConsent: string;
  /** backendSecretsEnv() : source IPC + noms des secrets retirés (valeur `undefined`). */
  secretsEnv: NodeJS.ProcessEnv;
  dataDir?: string;
  legalJurisdiction?: string;
  /** Clé de signature des packs (resolveLegalPackRepositoryConfig : fichier embarqué en app empaquetée). */
  legalPackPublicKey?: string;
  /** Connecteurs MCP activés, sérialisés ; toujours posé, même vide. */
  mcpServersJson: string;
  mcpExternalAccessFile: string;
  linkHostStateFile: string;
  /** Effacements de clé de fournisseur en ligne non confirmés (identifiants seulement), relus par le backend. */
  onlinePendingClearFile: string;
}

export interface BackendSpawnEnvInput {
  env: NodeJS.ProcessEnv;
  isPackaged: boolean;
  platform?: NodeJS.Platform;
  platformArch?: string;
  resourcesPath: string;
  desktopRoot: string;
  values: BackendExplicitValues;
}

/** Variables posées explicitement par le principal (ex-bloc inline de main.ts). */
export function backendExplicitEnv(v: BackendExplicitValues, isPackaged: boolean): NodeJS.ProcessEnv {
  return {
    PORT: String(v.port),
    HOST: "127.0.0.1",
    // ELECTRON_RUN_AS_NODE=1 fait tourner le binaire Electron comme un Node pur.
    ELECTRON_RUN_AS_NODE: "1",
    // CORS strict (refuse Origin "null" / file://) dans l'app packagée ; NODE_ENV n'est volontairement pas posé.
    ...(isPackaged ? { PRAXIA_STRICT_CORS: "1" } : {}),
    OLLAMA_BASE_PATH: v.realOllamaUrl,
    OLLAMA_BASE_URL: v.llmBaseUrl,
    // Verrouille le modèle d'embedding du backend sur celui qu'on installe.
    OLLAMA_EMBED_MODEL: v.embedModel,
    OLLAMA_CHAT_MODEL: v.chatModel,
    PRAXIA_AGENT_MODEL: v.chatModel,
    PRAXIA_CHAT_MODEL_FILE: v.chatModelFile,
    // Proxy Premium actif : le backend relit le consentement pour écrire la vraie destination à l'audit
    // (`online`, raison `praxia-premium`). Toujours posée (vide sans proxy) : une valeur héritée ne compte pas.
    PRAXIA_PREMIUM_LLM_SETTINGS_FILE: v.premiumLlmSettingsFile,
    // Identifiants OAuth publics du build (renouvellement des jetons du courriel) ; app construite seulement.
    ...backendOauthEnv(isPackaged, v.bakedOauth),
    PRAXIA_ENABLE_REAL_SECURITY: "true",
    PRAXIA_MIGRATION_CONSENT: v.migrationConsent,
    // Clé de la base, clé de licence et jetons internes : par le canal IPC, jamais dans l'environnement.
    ...v.secretsEnv,
    ...(v.dataDir ? { PRAXIA_DATA_DIR: v.dataDir } : {}),
    ...(v.legalJurisdiction ? { PRAXIA_LEGAL_JURISDICTION: v.legalJurisdiction } : {}),
    // Clé publique de signature des packs → le backend re-vérifie l'intégrité AU RUNTIME.
    ...(v.legalPackPublicKey ? { PRAXIA_LEGAL_PACK_PUBLIC_KEY: v.legalPackPublicKey } : {}),
    // Toujours posée, même vide : une valeur héritée ne peut pas déclarer un connecteur étranger.
    PRAXIA_MCP_SERVERS: v.mcpServersJson,
    PRAXIA_MCP_EXTERNAL_ACCESS_FILE: v.mcpExternalAccessFile,
    PRAXIA_LINK_HOST_STATE_FILE: v.linkHostStateFile,
    // Tant qu'un fournisseur y figure, le backend n'envoie rien vers lui (effacement de sa clé non confirmé).
    PRAXIA_ONLINE_PENDING_CLEAR_FILE: v.onlinePendingClearFile,
  };
}

export function buildBackendSpawnEnv(input: BackendSpawnEnvInput): NodeJS.ProcessEnv {
  const platform = input.platform ?? process.platform;
  const inherited = backendInheritedEnv(input.env, input.isPackaged, platform);
  const resources = { isPackaged: input.isPackaged, resourcesPath: input.resourcesPath, desktopRoot: input.desktopRoot };
  const merged: NodeJS.ProcessEnv = {
    ...legalApiTokenEnv(inherited, input.isPackaged),
    ...backendExplicitEnv(input.values, input.isPackaged),
    ...resolveDocumentRuntimeEnv({ ...resources, env: inherited }),
    ...resolveSqliteVecEnv({
      ...resources,
      ...(input.platformArch ? { platformArch: input.platformArch } : {}),
      env: inherited,
    }),
    ...(input.isPackaged ? { PATH: systemPath(platform, input.env) } : {}),
  };
  // Une valeur `undefined` retire la variable (spawn l'ignore) : l'objet rendu est exactement l'environnement lancé.
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * App empaquetée : identifiants OAuth publics du BUILD remis au backend (renouvellement des jetons Gmail / Outlook
 * émis par le principal avec ce même client). Jamais de secret ; aucun identifiant de l'environnement hérité.
 * Développement : rien, l'environnement du dev est déjà transmis.
 */
export function backendOauthEnv(isPackaged: boolean, baked: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  if (!isPackaged) return {};
  const out: NodeJS.ProcessEnv = {};
  for (const key of OAUTH_CLIENT_ID_KEYS) {
    const value = baked[key];
    if (value) out[key] = value;
  }
  return out;
}
