// Bake de la clé du KNOWLEDGE-PACK (`PRAXIA_PACK_KEY`, 64 hex) via le `define`
// esbuild — même mécanisme que les IDs OAuth publics (oauth-bake.mjs). La clé
// est FIXE et locale (pack = droit PUBLIC → chiffrement-au-repos/anti-copie, pas
// de la confidentialité) ; elle DOIT être identique côté build serveur du pack.
// Absente/mal formée → pas de define → lecture runtime de process.env conservée
// (dev + lancement avec env explicite restent fonctionnels).
const HEX64 = /^[0-9a-fA-F]{64}$/;

export function buildPackKeyDefine(env) {
  const value = (env?.PRAXIA_PACK_KEY ?? "").trim();
  if (!HEX64.test(value)) return { defines: {}, baked: false };
  return { defines: { "process.env.PRAXIA_PACK_KEY": JSON.stringify(value) }, baked: true };
}
