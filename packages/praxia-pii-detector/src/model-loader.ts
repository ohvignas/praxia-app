// Chargement + vérification SHA-256 des artefacts GLiNER depuis un dossier LOCAL.
//
// Sécurité (§14.7 design doc) : aucun fichier du modèle (ONNX, tokenizer,
// configs) n'est utilisé sans vérification de sa taille et de son SHA-256
// contre ce manifeste épinglé. Ce module ne fait AUCUN accès réseau :
// l'approvisionnement du modèle (embarqué dans l'app ou téléchargé à
// l'onboarding) est de la responsabilité de l'hôte.
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface GlinerManifestFile {
  /** Chemin relatif au dossier du modèle. */
  path: string;
  sha256: string;
  size: number;
}

export interface GlinerManifest {
  repo: string;
  /** Commit HF exact dont proviennent les fichiers (provenance). */
  revision: string;
  /** Chemin (dans `files`) du graphe ONNX à charger. */
  modelFile: string;
  files: readonly GlinerManifestFile[];
}

/**
 * Manifeste épinglé : `onnx-community/gliner_multi_pii-v1` @ 2e0397a7…
 * SHA-256 des gros fichiers = oid LFS publié par HF ; SHA-256 des configs JSON
 * calculés sur les fichiers de cette révision (2026-11-15).
 * Mettre à jour ce manifeste = changer de modèle = re-générer les SHA.
 */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

export const GLINER_MANIFEST: GlinerManifest = deepFreeze({
  repo: "onnx-community/gliner_multi_pii-v1",
  revision: "2e0397a7e8a250d76c37122232b3cbde42c8d629",
  modelFile: "onnx/model.onnx",
  files: [
    {
      // fp32, 1,16 Go. Les variantes quantisées (model_quantized/int8/uint8,
      // ~349 Mo) sont INUTILISABLES : mesuré le 2026-11-15, score « person »
      // ~0,37 au lieu de ~0,99 sur les mêmes phrases ⇒ rien détecté au seuil
      // 0,55. La variante fp16 ne se charge pas sur le provider CPU d'ORT
      // 1.24.3 avec l'optimisation de graphe par défaut.
      path: "onnx/model.onnx",
      sha256: "7704865e414f24591da6aee08716a25677855bc8a84af81396d90e40df1e68d2",
      size: 1_157_129_714,
    },
    {
      path: "tokenizer.json",
      sha256: "914bd3c8fb7b525af9e23b60d0ec7b1248ddb2b99014efd9c02ebeb022f8cab7",
      size: 16_331_948,
    },
    // `spm.model` (sentencepiece brut) n'est pas listé : le tokenizer est
    // construit depuis `tokenizer.json`, le fichier spm n'est jamais lu.
    {
      path: "tokenizer_config.json",
      sha256: "78f866883daf7ee2bc400200a155cdbe9116ed0a6ed597ff573ea2c9862a89a6",
      size: 1_806,
    },
    {
      path: "config.json",
      sha256: "8aece71b73ca0fbd6dd121ad755deb736e7757d053ced523c2e4959ff446d3f5",
      size: 28,
    },
    {
      path: "gliner_config.json",
      sha256: "69e141f7fe1864e0d81ab0e542c68387d588db62393bcd93b471d54dcf0f5c16",
      size: 732,
    },
    {
      path: "special_tokens_map.json",
      sha256: "9463f61e1b109a8eb4688b829260d7c6b1e6dff04c98ff7269bb89e2b92369b9",
      size: 286,
    },
    {
      path: "added_tokens.json",
      sha256: "030e747c4ca7992a3ac794c6fda9919352c88ae722e85178217cd083b450078d",
      size: 86,
    },
  ],
});

export type GlinerIntegrityReason = "missing" | "size_mismatch" | "sha256_mismatch";

/** Refus explicite : un fichier du modèle est absent ou ne correspond pas au manifeste. */
export class GlinerModelIntegrityError extends Error {
  readonly reason: GlinerIntegrityReason;
  readonly file: string;
  constructor(reason: GlinerIntegrityReason, file: string) {
    super(`[pii-detector] modèle GLiNER refusé : ${file} (${reason})`);
    this.name = "GlinerModelIntegrityError";
    this.reason = reason;
    this.file = file;
  }
}

/**
 * Vrai si chaque fichier du manifeste est présent avec la bonne taille (sans hash :
 * contrôle rapide pour expliquer un refus « détecteur non installé »). Le chargement
 * reste soumis à `loadVerifiedGlinerModel` (SHA-256).
 */
export function glinerModelInstalled(modelDir: string = getCacheDir(), manifest: GlinerManifest = GLINER_MANIFEST): boolean {
  return manifest.files.every((f) => {
    try {
      const st = statSync(join(modelDir, f.path));
      return st.isFile() && st.size === f.size;
    } catch {
      return false;
    }
  });
}

/** Dossier par défaut du modèle. Override via env `PRAXIA_MODELS_DIR`. */
export function getCacheDir(): string {
  const base = process.env["PRAXIA_MODELS_DIR"] ?? join(homedir(), ".praxia", "models");
  return join(base, "gliner_multi_pii-v1");
}

/** Taille des blocs lus pour le hash en streaming (8 Mio). */
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;

export interface LoadVerifiedOptions {
  /** Taille des blocs de lecture/hash. Défaut 8 Mio. */
  chunkBytes?: number;
}

/**
 * Lit UN fichier : taille contrôlée sur le descripteur ouvert AVANT toute
 * lecture (refus immédiat d'un fichier de taille fausse), puis lecture par
 * blocs dans un tampon unique pré-alloué avec hash incrémental. Rend la main
 * à la boucle d'événements entre deux blocs, sans copie intermédiaire du
 * fichier entier pendant la vérification. Le pic reste ≈ 2 × la taille du
 * modèle, transitoirement, pendant `InferenceSession.create` (qui copie très
 * probablement le tampon) jusqu'à `files.clear()`.
 */
async function readVerified(
  modelDir: string,
  file: GlinerManifestFile,
  chunkBytes: number,
): Promise<Buffer> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(join(modelDir, file.path), "r");
  } catch {
    throw new GlinerModelIntegrityError("missing", file.path);
  }
  try {
    const st = await handle.stat();
    if (!st.isFile()) throw new GlinerModelIntegrityError("missing", file.path);
    if (st.size !== file.size) throw new GlinerModelIntegrityError("size_mismatch", file.path);

    const buf = Buffer.allocUnsafe(file.size);
    const hash = createHash("sha256");
    let offset = 0;
    while (offset < file.size) {
      const len = Math.min(chunkBytes, file.size - offset);
      const { bytesRead } = await handle.read(buf, offset, len, offset);
      if (bytesRead === 0) throw new GlinerModelIntegrityError("size_mismatch", file.path);
      hash.update(buf.subarray(offset, offset + bytesRead));
      offset += bytesRead;
    }
    // Le fichier ne doit pas avoir grossi depuis le stat.
    const { bytesRead: extra } = await handle.read(Buffer.alloc(1), 0, 1, file.size);
    if (extra !== 0) throw new GlinerModelIntegrityError("size_mismatch", file.path);
    if (hash.digest("hex") !== file.sha256) {
      throw new GlinerModelIntegrityError("sha256_mismatch", file.path);
    }
    return buf;
  } finally {
    await handle.close();
  }
}

/**
 * Lit chaque fichier du manifeste sous `modelDir` et vérifie taille + SHA-256
 * (taille d'abord, sans lire le contenu ; hash en streaming).
 * Retourne le contenu vérifié (le détecteur n'utilise QUE ces octets : pas de
 * relecture disque entre vérification et usage). Rejette avec
 * `GlinerModelIntegrityError` au premier écart.
 */
export async function loadVerifiedGlinerModel(
  modelDir: string,
  manifest: GlinerManifest = GLINER_MANIFEST,
  options: LoadVerifiedOptions = {},
): Promise<Map<string, Buffer>> {
  const chunkBytes = Math.max(1, options.chunkBytes ?? DEFAULT_CHUNK_BYTES);
  const out = new Map<string, Buffer>();
  for (const file of manifest.files) {
    out.set(file.path, await readVerified(modelDir, file, chunkBytes));
  }
  return out;
}
