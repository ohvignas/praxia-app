// Restauration de la clé par la phrase de récupération (base `praxia.db` présente sans `praxia-master.key` sur ce
// Mac). Seul chemin qui réécrit la clé d'une base existante ; ouvert seulement quand le principal constate qu'une
// restauration est attendue. SÉCURITÉ : la phrase n'est jamais journalisée ni renvoyée.
// Sans dépendance à Electron (testable hors Electron).
import type { SecureIpc } from "./ipc-guard";
import type { RestoreOutcome } from "./restore-flow";

export type { RestoreOutcome };

export type RestorePhraseResult =
  | { restored: true; servicesStarted: boolean }
  | { restored: false; reason: "not_needed" | "invalid_phrase" | "not_opened" | "services_failed" | "salt_missing" };

export interface RestorePhraseIpcDeps {
  /** Une restauration est-elle attendue (base présente, clé absente ou pas encore prouvée) ? */
  needed(): Promise<boolean>;
  isValid(mnemonic: string): boolean;
  restore(mnemonic: string): Promise<RestoreOutcome>;
}

/** 24 mots en minuscules, séparés d'une espace. */
function normalize(input: string): string {
  return input.trim().toLowerCase().split(/\s+/).join(" ");
}

export function registerRestorePhraseIpc(ipc: Pick<SecureIpc, "handle">, deps: RestorePhraseIpcDeps): void {
  ipc.handle("praxia:restore-from-phrase", async (_event, input: unknown): Promise<RestorePhraseResult> => {
    if (typeof input !== "string" || input.length > 1_000) return { restored: false, reason: "invalid_phrase" };
    const mnemonic = normalize(input);
    if (!deps.isValid(mnemonic)) return { restored: false, reason: "invalid_phrase" };
    if (!(await deps.needed())) return { restored: false, reason: "not_needed" };
    const outcome = await deps.restore(mnemonic);
    if (outcome === "not_opened" || outcome === "services_failed" || outcome === "salt_missing") {
      return { restored: false, reason: outcome };
    }
    return { restored: true, servicesStarted: outcome === "opened" };
  });
}
