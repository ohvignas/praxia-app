// Observabilite de la compaction. Compteurs en memoire (process) + log debug opt-in
// (PRAXIA_COMPACTION_DEBUG=1). Rend visibles les pannes au lieu du catch {} muet,
// sans spammer la prod. Exporte pour test.

export interface CompactionMetrics {
  summaries: number;
  summaryFailures: number;
  indexed: number;
  indexFailures: number;
  recalls: number;
  recallFailures: number;
}

export const compactionMetrics: CompactionMetrics = {
  summaries: 0,
  summaryFailures: 0,
  indexed: 0,
  indexFailures: 0,
  recalls: 0,
  recallFailures: 0,
};

export function resetCompactionMetrics(): void {
  compactionMetrics.summaries = 0;
  compactionMetrics.summaryFailures = 0;
  compactionMetrics.indexed = 0;
  compactionMetrics.indexFailures = 0;
  compactionMetrics.recalls = 0;
  compactionMetrics.recallFailures = 0;
}

export function logCompaction(event: string, detail?: unknown): void {
  if (process.env.PRAXIA_COMPACTION_DEBUG === "1") {
    console.debug(`[compaction] ${event}`, detail ?? ""); // log debug opt-in uniquement
  }
}
