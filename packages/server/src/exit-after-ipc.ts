// Sortie du backend sur erreur : les messages IPC envoyés juste avant (état de migration, dont la demande d'accord
// d'un build d'essai) partent de façon asynchrone ; un process.exit immédiat les perd. On sort donc une fois le
// canal vidé (rappel du dernier envoi, les messages partant dans l'ordre), au plus tard après `graceMs`.

const EXIT_FLUSH_MESSAGE = "praxia:exit-flush";

export function exitAfterIpcFlush(code: number, graceMs = 2_000): void {
  process.exitCode = code;
  if (typeof process.send !== "function" || !process.connected) {
    process.exit(code);
  }
  const done = (): never => process.exit(code);
  try {
    process.send({ type: EXIT_FLUSH_MESSAGE }, undefined, {}, done);
  } catch {
    done();
  }
  setTimeout(done, graceMs).unref();
}
