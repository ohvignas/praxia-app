// Wrapper keytar — accès sécurisé au Keychain macOS / Credential Manager Windows / libsecret Linux.
//
// Tous les secrets Praxia sont stockés sous le namespace `praxia.*` pour faciliter
// le nettoyage et éviter les collisions avec d'autres apps.
//
// keytar est une dep native (libsecret sur Linux). On la charge en LAZY :
// importer ce module (ou le barrel `@praxia/auth`) ne doit PAS déclencher le
// chargement de libsecret — sinon les tests/CI Linux sans libsecret cassent.
// keytar n'est résolu qu'au premier appel réel d'une fonction keychain.
// keytar est chargé en LAZY (import dynamique) pour qu'importer ce module ne
// déclenche PAS le chargement de la dep native (libsecret sur Linux). Interface
// minimale des fonctions utilisées — évite tout import (type ou valeur) au top.
interface KeytarApi {
  setPassword(service: string, account: string, password: string): Promise<void>;
  getPassword(service: string, account: string): Promise<string | null>;
  deletePassword(service: string, account: string): Promise<boolean>;
  findCredentials(service: string): Promise<{ account: string; password: string }[]>;
}

let keytarPromise: Promise<KeytarApi> | null = null;

function getKeytar(): Promise<KeytarApi> {
  if (keytarPromise === null) {
    // CJS interop : l'API peut être sous `.default` ou directement sur le namespace.
    keytarPromise = import("keytar").then((m): KeytarApi => {
      const withDefault = m as { default?: KeytarApi };
      return withDefault.default ?? m;
    });
  }
  return keytarPromise;
}

const NAMESPACE = "praxia";

function fullService(service: string): string {
  return `${NAMESPACE}.${service}`;
}

/**
 * Stocke un secret. Si une entrée existe déjà pour (service, account),
 * elle est écrasée.
 */
export async function setSecret(service: string, account: string, secret: string): Promise<void> {
  const keytar = await getKeytar();
  await keytar.setPassword(fullService(service), account, secret);
}

/** Récupère un secret. Renvoie `null` si pas trouvé. */
export async function getSecret(service: string, account: string): Promise<string | null> {
  const keytar = await getKeytar();
  return keytar.getPassword(fullService(service), account);
}

/** Supprime un secret. Renvoie `true` si supprimé, `false` si pas trouvé. */
export async function deleteSecret(service: string, account: string): Promise<boolean> {
  const keytar = await getKeytar();
  return keytar.deletePassword(fullService(service), account);
}

/** Liste tous les comptes pour un service Praxia donné. */
export async function listAccounts(service: string): Promise<readonly { account: string }[]> {
  const keytar = await getKeytar();
  const creds = await keytar.findCredentials(fullService(service));
  return creds.map((c: { account: string }) => ({ account: c.account }));
}

/**
 * Stocke un Buffer (clé binaire) en l'encodant base64.
 * À utiliser pour la master-key, les sels, etc.
 */
export async function setBinarySecret(
  service: string,
  account: string,
  data: Buffer | Uint8Array,
): Promise<void> {
  await setSecret(service, account, Buffer.from(data).toString("base64"));
}

/** Récupère un Buffer binaire. Renvoie `null` si pas trouvé. */
export async function getBinarySecret(
  service: string,
  account: string,
): Promise<Buffer | null> {
  const s = await getSecret(service, account);
  return s ? Buffer.from(s, "base64") : null;
}
