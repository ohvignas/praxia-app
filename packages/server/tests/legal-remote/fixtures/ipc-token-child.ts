// Processus fils du test d'intégration : la VRAIE source de jeton du backend, sur le VRAI canal IPC du processus.
import { createIpcTokenSource, processTokenChannel } from "../../../src/legal-remote/ipc-token-source";

const channel = processTokenChannel();
if (channel === null) {
  process.stdout.write("RESULT no_channel\n");
  process.exit(2);
}
const source = createIpcTokenSource({ channel, timeoutMs: 5_000 });
void source.get().then((token) => {
  // Le jeton n'est jamais écrit : seule sa présence et le motif d'un refus sortent.
  process.stdout.write(`RESULT token=${token !== null ? "present" : "absent"} refusal=${String(source.refusal())}\n`);
  process.disconnect?.();
  process.exit(0);
});
