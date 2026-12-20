// Point d'entrée du backend lancé par l'app de bureau. Reçoit d'abord les secrets de démarrage par le canal IPC
// (`PRAXIA_SECRETS_SOURCE=ipc`), puis charge le serveur. `dev-server.ts` lit ses réglages à son chargement : il ne
// doit donc être chargé qu'après. Hors de l'app (développement, banc de test), rien ne change : les variables
// d'environnement restent lues telles quelles.
import { applyBootSecrets, receiveBootSecrets } from "./boot-secrets.js";
import { exitAfterIpcFlush } from "./exit-after-ipc.js";
import { exitWhenParentDisconnects } from "./exit-on-parent-disconnect.js";

// Avant boot() : couvre aussi la phase de réception des secrets.
exitWhenParentDisconnects();

async function boot(): Promise<void> {
  if (process.env.PRAXIA_SECRETS_SOURCE === "ipc") {
    applyBootSecrets(process.env, await receiveBootSecrets(process));
  }
  await import("./dev-server.js");
}

boot().catch((err: unknown) => {
  // Jamais de valeur dans ce message : seulement la cause.
  // La pile d'appel (noms de fichiers et de fonctions, pas de valeur) est gardée pour le diagnostic.
  process.stderr.write(
    `[backend] démarrage impossible : ${err instanceof Error ? `${err.name}: ${err.message}\n${err.stack ?? ""}` : "erreur inconnue"}\n`,
  );
  // Après l'envoi des messages IPC déjà partis (état de migration) : un exit immédiat les perdrait.
  exitAfterIpcFlush(1);
});
