export interface DeltaIndexEntry {
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly path: string;
}

export interface DeltaIndex {
  readonly deltas: readonly DeltaIndexEntry[];
}

export type DeltaPlan = { mode: "delta"; path: string } | { mode: "full" };

/**
 * Decide whether to apply a single-hop delta `installed -> target` or fall back
 * to a full download. Single-hop only (YAGNI — no multi-hop chaining): if no
 * direct `installedVersion -> targetVersion` entry exists, fall back to full.
 */
export function planDeltaOrFull(input: {
  installedVersion: string | null;
  targetVersion: string;
  index: DeltaIndex | null;
}): DeltaPlan {
  const { installedVersion, targetVersion, index } = input;
  if (installedVersion === null || installedVersion === targetVersion || !index) {
    return { mode: "full" };
  }
  const hop = index.deltas.find((d) => d.fromVersion === installedVersion && d.toVersion === targetVersion);
  return hop ? { mode: "delta", path: hop.path } : { mode: "full" };
}
