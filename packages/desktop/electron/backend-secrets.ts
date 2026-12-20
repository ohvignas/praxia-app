// Remise des secrets de démarrage au backend par le canal IPC du processus fils (issue #496).
//
// Avant : la clé de la base chiffrée, la clé de licence et trois jetons internes étaient dans les variables
// d'environnement du lancement du backend, lisibles par tout processus du même utilisateur (`ps eww <pid>`).
// Maintenant : le backend les demande une fois au démarrage, par le même canal que le jeton legal-api.
// Les noms et les types de message doivent rester ceux de `packages/server/src/boot-secrets.ts`.

export const BOOT_SECRETS_REQUEST = "praxia:boot-secrets:request";
export const BOOT_SECRETS_REPLY = "praxia:boot-secrets";

export const BOOT_SECRET_NAMES = [
  "PRAXIA_DB_KEY",
  "PRAXIA_LICENSE_KEY",
  "PRAXIA_BRIDGE_TOKEN",
  "PRAXIA_IMPORT_GRANT_TOKEN",
  "PRAXIA_INTERNAL_TOKEN",
] as const;
export type BootSecretName = (typeof BOOT_SECRET_NAMES)[number];
export type BootSecretValues = Partial<Record<BootSecretName, string | null | undefined>>;

export interface SecretsBridgeChild {
  on(event: "message", listener: (message: unknown) => void): unknown;
  // Message typé (objet simple) : compatible avec `send(message: Serializable, …)` de ChildProcess.
  send?: ((message: { type: string; values: Partial<Record<BootSecretName, string>> }) => boolean) | undefined;
  connected?: boolean;
}

/**
 * Répond à la demande de secrets du backend. UNE seule remise par processus lancé : une seconde demande est ignorée.
 * `provide` est appelé au moment de la demande (la clé de licence est relue du trousseau à ce moment-là).
 * Seuls les noms de la liste fermée partent ; une valeur vide ou absente n'est pas envoyée.
 */
export function attachBackendSecretsBridge(child: SecretsBridgeChild, provide: () => BootSecretValues): void {
  let delivered = false;
  child.on("message", (raw) => {
    if (delivered || raw === null || typeof raw !== "object") return;
    if ((raw as Record<string, unknown>).type !== BOOT_SECRETS_REQUEST) return;
    if (child.connected === false || typeof child.send !== "function") return;
    const provided = provide();
    const values: Partial<Record<BootSecretName, string>> = {};
    for (const name of BOOT_SECRET_NAMES) {
      const value = provided[name];
      if (typeof value === "string" && value.length > 0) values[name] = value;
    }
    delivered = true;
    try {
      child.send({ type: BOOT_SECRETS_REPLY, values });
    } catch {
      // Backend arrêté entre-temps : rien à transmettre.
    }
  });
}

/**
 * Environnement de lancement du backend, côté secrets : aucun secret, seulement l'indication qu'ils viendront par le
 * canal. Les valeurs de ces noms héritées de l'environnement de l'app sont retirées (`undefined` : non transmises).
 */
export function backendSecretsEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { PRAXIA_SECRETS_SOURCE: "ipc" };
  for (const name of BOOT_SECRET_NAMES) env[name] = undefined;
  return env;
}
