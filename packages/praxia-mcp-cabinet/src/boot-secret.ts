import { Socket } from "node:net";

/**
 * Clé de la base remise par le backend sur le descripteur 3, et non par l'environnement de lancement (#520).
 *
 * L'environnement de lancement d'un processus se lit depuis tout autre processus du même utilisateur (`ps eww <pid>`).
 * Ce qui est posé dans `process.env` après le lancement n'y apparaît pas. Le backend lance donc ce connecteur avec
 * `PRAXIA_SECRETS_FD=3`, écrit une ligne JSON `{"PRAXIA_DB_KEY":"<64 hex>"}` sur ce descripteur et le ferme.
 *
 * Seul le descripteur fait foi : une `PRAXIA_DB_KEY` héritée du lancement est retirée. Une entrée mal formée, ou un
 * descripteur pas fermé dans les 2 s, arrête le processus (code 1) sans jamais montrer la valeur.
 */
const SECRETS_FD = 3;
const KEY_NAME = "PRAXIA_DB_KEY";
const MAX_BYTES = 4096;
/** Au-delà, le backend n'a rien envoyé à temps : on abandonne plutôt que d'attendre sans fin. */
const READ_TIMEOUT_MS = 2000;

function fail(): never {
  process.stderr.write("praxia-mcp-cabinet : secret de démarrage invalide.\n");
  process.exit(1);
}

/**
 * Lit le descripteur jusqu'à la fin, borné dans le temps. Lecture par événements (`net.Socket`) : un `readSync` sur un
 * descripteur bloquant que le backend ne fermerait jamais attendrait sans fin, et aucune échéance ne l'interromprait.
 */
function readFdToEnd(fd: number): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const socket = new Socket({ fd, readable: true, writable: false });
    const timer = setTimeout(fail, READ_TIMEOUT_MS);
    socket.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BYTES) fail();
      chunks.push(chunk);
    });
    socket.on("error", () => fail());
    socket.on("end", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
  });
}

export async function readBootSecretFromFd(env: NodeJS.ProcessEnv): Promise<void> {
  if (env.PRAXIA_SECRETS_FD !== String(SECRETS_FD)) return;
  delete env.PRAXIA_SECRETS_FD;
  delete env[KEY_NAME];
  let parsed: unknown;
  const raw = await readFdToEnd(SECRETS_FD);
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail();
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) fail();
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.some(([name]) => name !== KEY_NAME)) fail();
  const key = (parsed as Record<string, unknown>)[KEY_NAME];
  if (key === undefined) return;
  if (typeof key !== "string" || !/^[0-9a-fA-F]{64}$/.test(key)) fail();
  env[KEY_NAME] = key;
}
