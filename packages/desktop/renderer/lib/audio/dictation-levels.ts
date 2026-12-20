export const DICTATION_BAR_COUNT = 7;

/** Normalise les niveaux fréquence du micro en barres 0–1 pour l'UI. */
export function levelsFromAnalyser(analyser: AnalyserNode, barCount = DICTATION_BAR_COUNT): number[] {
  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(data);
  const step = Math.max(1, Math.floor(data.length / barCount));
  const bars: number[] = [];
  for (let i = 0; i < barCount; i++) {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += data[i * step + j] ?? 0;
    bars.push(Math.min(1, (sum / step / 255) * 2.2));
  }
  return bars;
}
