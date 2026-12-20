// Quantization int8 unit/symmetric des embeddings bge-m3 (L2-normalisés, donc
// chaque composante ∈ [-1, 1]). Échelle FIXE = 127 : q = sign(x)·round(|clamp(x)|·127)
// ∈ [-127, 127]. Arrondi SYMÉTRIQUE (round-half-away-from-zero) : `Math.round`
// arrondit les demis vers +∞ (round(-63.5) = -63 ≠ -64) → biais directionnel ;
// on l'évite pour que quantize(-x) = -quantize(x). Stocké en BLOB de N octets
// signés pour la table vec0 (embedding int8[1024]). L'erreur de reconstruction
// est bornée par 1/127 (≈ 0.0079) par composante — négligeable devant la
// séparation cosine utile. Module PARTAGÉ : B-client quantize la requête avec CE
// code → identité byte-à-byte build↔runtime.

export const INT8_SCALE = 127;

function clampUnit(x: number): number {
  if (x > 1) return 1;
  if (x < -1) return -1;
  return x;
}

/** float32 unitaire → Int8Array (un int8 par dimension, [-127, 127]), arrondi symétrique. */
export function quantizeInt8(vec: readonly number[]): Int8Array {
  const out = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    const v = clampUnit(vec[i]!);
    out[i] = Math.sign(v) * Math.round(Math.abs(v) * INT8_SCALE);
  }
  return out;
}

/** Idem mais en Buffer (BLOB) pour binder dans vec0 (embedding int8[N]). */
export function quantizeInt8ToBuffer(vec: readonly number[]): Buffer {
  const q = quantizeInt8(vec);
  return Buffer.from(q.buffer, q.byteOffset, q.byteLength);
}

/** int8 (Buffer ou Int8Array) → Float32Array (dé-quantization q / 127). */
export function dequantizeInt8(q: Int8Array | Buffer): Float32Array {
  const src =
    q instanceof Int8Array ? q : new Int8Array(q.buffer, q.byteOffset, q.byteLength);
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 1) {
    out[i] = src[i]! / INT8_SCALE;
  }
  return out;
}
