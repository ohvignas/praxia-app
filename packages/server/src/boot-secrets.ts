/**
 * Secrets de démarrage du backend, reçus du processus principal de l'app par le canal IPC du processus fils
 * (`child_process`, quatrième descripteur), et non plus par les variables d'environnement du lancement.
 *
 * Pourquoi : l'environnement de lancement d'un processus est lisible par tout autre processus du même utilisateur
 * (`ps eww <pid>`). La clé de la base chiffrée et la clé de licence n'y figurent donc plus. Elles sont posées ici,
 * dans la mémoire de ce processus, après réception ; ce qui est posé après le lancement n'apparaît pas dans `ps`.
 * Les processus que le backend lance reçoivent un environnement en liste blanche (`tool-env.ts` pour les outils de
 * documents, `mcpProcessEnv` pour les connecteurs MCP) : ils n'en héritent pas. Le connecteur MCP « Données cabinet »
 * (`cabinetAccess`) reçoit la clé de la base par un descripteur hérité (fd 3, `SecretFdStdioTransport`), jamais par
 * son environnement de lancement (#520).
 *
 * Rien n'est journalisé : ni valeur, ni longueur.
 */
export const BOOT_SECRETS_REQUEST = "praxia:boot-secrets:request";
export const BOOT_SECRETS_REPLY = "praxia:boot-secrets";

/** Liste fermée : seuls ces noms peuvent être posés par le canal. */
export const BOOT_SECRET_NAMES = [
  "PRAXIA_DB_KEY",
  "PRAXIA_LICENSE_KEY",
  "PRAXIA_BRIDGE_TOKEN",
  "PRAXIA_IMPORT_GRANT_TOKEN",
  "PRAXIA_INTERNAL_TOKEN",
] as const;
export type BootSecretName = (typeof BOOT_SECRET_NAMES)[number];
export type BootSecrets = Partial<Record<BootSecretName, string>>;

const NAMES: ReadonlySet<string> = new Set(BOOT_SECRET_NAMES);
const MAX_VALUE_LENGTH = 8192;

/** Ce dont la réception a besoin d'un processus (le vrai, ou un faux dans les tests). */
export interface BootSecretsProcess {
  send?: ((message: unknown) => boolean) | undefined;
  connected?: boolean;
  on(event: "message", listener: (message: unknown) => void): unknown;
  off(event: "message", listener: (message: unknown) => void): unknown;
}

export class BootSecretsError extends Error {
  constructor(readonly reason: "no_channel" | "timeout") {
    super(
      reason === "no_channel"
        ? "Le backend a été lancé sans canal IPC : il ne peut pas recevoir ses secrets de démarrage."
        : "Le processus principal n'a pas remis les secrets de démarrage à temps.",
    );
    this.name = "BootSecretsError";
  }
}

/** Garde les seules entrées attendues : nom de la liste fermée, chaîne non vide, sans octet nul, de taille bornée. */
export function sanitizeBootSecrets(raw: unknown): BootSecrets | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: BootSecrets = {};
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!NAMES.has(name)) continue;
    if (typeof value !== "string" || value.length === 0 || value.length > MAX_VALUE_LENGTH || value.includes("\0")) continue;
    out[name as BootSecretName] = value;
  }
  return out;
}

/** Demande les secrets au processus principal et attend sa réponse. Un message mal formé est ignoré. */
export function receiveBootSecrets(proc: BootSecretsProcess, o: { timeoutMs?: number } = {}): Promise<BootSecrets> {
  return new Promise((resolve, reject) => {
    if (typeof proc.send !== "function" || proc.connected === false) {
      reject(new BootSecretsError("no_channel"));
      return;
    }
    const onMessage = (raw: unknown): void => {
      if (raw === null || typeof raw !== "object") return;
      const m = raw as Record<string, unknown>;
      if (m.type !== BOOT_SECRETS_REPLY) return;
      const secrets = sanitizeBootSecrets(m.values);
      if (secrets === null) return;
      clearTimeout(timer);
      proc.off("message", onMessage);
      resolve(secrets);
    };
    const timer = setTimeout(() => {
      proc.off("message", onMessage);
      reject(new BootSecretsError("timeout"));
    }, o.timeoutMs ?? 15_000);
    proc.on("message", onMessage);
    try {
      proc.send({ type: BOOT_SECRETS_REQUEST });
    } catch {
      clearTimeout(timer);
      proc.off("message", onMessage);
      reject(new BootSecretsError("no_channel"));
    }
  });
}

/**
 * Pose les secrets reçus dans l'environnement en mémoire de ce processus. Toute valeur de ces noms héritée du
 * lancement est d'abord retirée : seul le canal fait foi (une clé de licence absente reste absente).
 */
export function applyBootSecrets(env: NodeJS.ProcessEnv, secrets: BootSecrets): void {
  for (const name of BOOT_SECRET_NAMES) delete env[name];
  for (const name of BOOT_SECRET_NAMES) {
    const value = secrets[name];
    if (value !== undefined) env[name] = value;
  }
}
