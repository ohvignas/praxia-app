// Processus fils du test exit-after-ipc : envoie des messages volumineux puis sort par exitAfterIpcFlush.
import { exitAfterIpcFlush } from "../../src/exit-after-ipc.js";

const payload = "x".repeat(64 * 1024);
for (let i = 0; i < 50; i += 1) process.send?.({ type: "praxia:migration-status", state: "consent-required", i, payload });
exitAfterIpcFlush(1);
