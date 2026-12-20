/** Manifeste Whisper embarqué (dictée locale FR). Modifié = re-run prepare:whisper. */
export const WHISPER_MODEL_ID = "onnx-community/whisper-base";
/** int8 casse sous @huggingface/transformers 4.2 (MatMulNBits / scales manquants) — q4 OK. */
export const WHISPER_DTYPE = "q4";

export const WHISPER_MANIFEST = {
  repo: WHISPER_MODEL_ID,
  dtype: WHISPER_DTYPE,
  /** Fichiers requis sous public/models/onnx-community/whisper-base/ */
  files: [
    { remote: "config.json", local: "config.json", size: 2243 },
    { remote: "generation_config.json", local: "generation_config.json", size: 3832 },
    { remote: "preprocessor_config.json", local: "preprocessor_config.json", size: 339 },
    { remote: "tokenizer.json", local: "tokenizer.json", size: 2480466 },
    { remote: "tokenizer_config.json", local: "tokenizer_config.json", size: 282682 },
    { remote: "merges.txt", local: "merges.txt", size: 493869 },
    { remote: "normalizer.json", local: "normalizer.json", size: 52666 },
    { remote: "vocab.json", local: "vocab.json", size: 1036584 },
    { remote: "added_tokens.json", local: "added_tokens.json", size: 34604 },
    { remote: "special_tokens_map.json", local: "special_tokens_map.json", size: 2194 },
    { remote: "onnx/encoder_model_q4.onnx", local: "onnx/encoder_model_q4.onnx", size: 18772451 },
    {
      remote: "onnx/decoder_model_merged_q4.onnx",
      local: "onnx/decoder_model_merged_q4.onnx",
      size: 123602419,
    },
  ],
};

export function whisperModelDirFromPublicRoot(publicRoot) {
  return `${publicRoot}/models/${WHISPER_MODEL_ID}`;
}
