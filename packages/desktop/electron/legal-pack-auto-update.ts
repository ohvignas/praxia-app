export function shouldCheckNow(input: { lastCheckMs: number | null; nowMs: number; intervalMs: number }): boolean {
  if (input.lastCheckMs === null) return true;
  return input.nowMs - input.lastCheckMs >= input.intervalMs;
}

/**
 * « Serveur seul » : pour la France, quand la bibliothèque juridique en ligne est en service, le pack local n'est plus
 * consulté. Sa mise à jour n'est donc plus vérifiée ni proposée (elle coûterait 1,6 Go pour rien). Bibliothèque en ligne
 * désactivée par l'exploitant, ou autre juridiction : la vérification continue comme avant.
 */
export function packUpdateCheckApplies(input: { jurisdictionId: string; onlineLibraryInService: boolean }): boolean {
  return !(input.jurisdictionId === "FR" && input.onlineLibraryInService);
}

export type AutoUpdateDecision =
  | { kind: "offer"; targetVersion: string; totalBytes: number }
  | { kind: "skip"; reason: "current" | "not_entitled" };

export function decideAutoUpdate(input: {
  updatesAllowed: boolean;
  plan: { action: "install" | "update" | "none"; targetVersion: string; totalBytes: number };
}): AutoUpdateDecision {
  if (input.plan.action === "none") return { kind: "skip", reason: "current" };
  if (!input.updatesAllowed) return { kind: "skip", reason: "not_entitled" };
  return { kind: "offer", targetVersion: input.plan.targetVersion, totalBytes: input.plan.totalBytes };
}

export interface LegalPackUpdateCheck {
  currentVersion: string | null;
  updateAvailable: boolean;
  targetVersion: string | null;
  totalBytes: number;
  updatesAllowed: boolean;
}

/**
 * Maps a `planUpdate` plan + subscription entitlement into the on-demand check
 * result surfaced in the library settings. `updateAvailable` is true only when an
 * update is BOTH pending AND entitled (reuses `decideAutoUpdate`). `currentVersion`
 * is the installed version (plan's rollback version, or the target when already current).
 */
export function summarizeUpdateCheck(input: {
  updatesAllowed: boolean;
  plan: { action: "install" | "update" | "none"; targetVersion: string; totalBytes: number; rollbackVersion: string | null };
}): LegalPackUpdateCheck {
  const { updatesAllowed, plan } = input;
  const currentVersion = plan.rollbackVersion ?? (plan.action === "none" ? plan.targetVersion : null);
  const decision = decideAutoUpdate({ updatesAllowed, plan });
  if (decision.kind === "offer") {
    return { currentVersion, updateAvailable: true, targetVersion: decision.targetVersion, totalBytes: decision.totalBytes, updatesAllowed };
  }
  return { currentVersion, updateAvailable: false, targetVersion: null, totalBytes: 0, updatesAllowed };
}
