/** Cache LRU borné des embeddings de requête (les recherches répètent souvent les mêmes termes). */
export function createQueryEmbeddingCache(embed: (q: string) => Promise<number[]>, max = 256) {
  const map = new Map<string, number[]>();
  return async function cachedEmbed(q: string): Promise<number[]> {
    const hit = map.get(q);
    if (hit) { map.delete(q); map.set(q, hit); return hit; }     // LRU touch
    const vec = await embed(q);
    map.set(q, vec);
    if (map.size > max) map.delete(map.keys().next().value as string);
    return vec;
  };
}
