// Stub du module Node `child_process` pour la build navigateur (renderer).
//
// `@ai-sdk/mcp` (dépendance transitive de `ai`) importe `spawn` pour son client
// MCP stdio — code Node, JAMAIS utilisé côté renderer (aucun client MCP créé ici).
// Ce stub satisfait la résolution des imports nommés par le bundler ; l'appeler
// lèverait une erreur (ce qui n'arrive jamais en pratique).

function unavailable(): never {
  throw new Error("child_process indisponible dans le renderer (stub navigateur)");
}

export const spawn = unavailable;
export const spawnSync = unavailable;
export const exec = unavailable;
export const execFile = unavailable;
export const execSync = unavailable;
export const fork = unavailable;

export default { spawn, spawnSync, exec, execFile, execSync, fork };
