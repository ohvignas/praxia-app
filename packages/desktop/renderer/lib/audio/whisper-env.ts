/** Modèle Whisper embarqué (voir scripts/prepare-whisper.mjs). */
export const WHISPER_MODEL_ID = "onnx-community/whisper-base";
export const WHISPER_DTYPE = "q4";

type TransformersEnv = {
  localModelPath: string;
  allowRemoteModels: boolean;
  allowLocalModels: boolean;
};

/** URL de base des modèles embarqués (public/models → dist/models au build). */
export function whisperModelsBaseUrl(): string {
  if (typeof window === "undefined") return "/models/";
  return new URL("models/", window.location.href).href;
}

/** Force le chargement local (pas de HuggingFace au runtime). */
export function configureWhisperEnv(env: TransformersEnv): void {
  env.localModelPath = whisperModelsBaseUrl();
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
}

/** Vérifie que config.json est joignable (modèle préparé). */
export async function isWhisperModelBundled(): Promise<boolean> {
  if (typeof fetch === "undefined") return false;
  const url = new URL(`${WHISPER_MODEL_ID}/config.json`, whisperModelsBaseUrl()).href;
  try {
    const res = await fetch(url, { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}
