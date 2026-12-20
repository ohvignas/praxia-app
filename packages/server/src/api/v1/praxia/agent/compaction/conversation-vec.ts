// Helpers vecteurs (float32 LE, L2-normalisé, cosinus) calqués sur cases/vector-index.ts.
// COPIÉS volontairement (12 lignes) pour rester découplé du fichier que l'agent RAG
// modifie activement (perf/rag-vector-float32). Ne pas importer vector-index.ts ici.

export function float32ToBlob(vec: number[]): Buffer {
  const buf = Buffer.alloc(vec.length * 4);
  for (let i = 0; i < vec.length; i++) buf.writeFloatLE(vec[i]!, i * 4);
  return buf;
}

export function blobToFloat32(buf: Buffer): number[] {
  const len = Math.floor(buf.length / 4);
  const vec = new Array<number>(len);
  for (let i = 0; i < len; i++) vec[i] = buf.readFloatLE(i * 4);
  return vec;
}

export function normalizeL2(vec: number[]): number[] {
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm);
  if (norm === 0) return vec.slice();
  return vec.map((v) => v / norm);
}

export function cosine(a: number[], b: number[]): number {
  // a et b supposés de même dimension ; produit scalaire de vecteurs normalisés.
  const n = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < n; i++) dot += a[i]! * b[i]!;
  return dot;
}
