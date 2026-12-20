// Détecteur GLiNER Praxia — runtime 100 % local, prévu pour tourner dans le
// processus backend (Node / ELECTRON_RUN_AS_NODE) :
//   - tokenizer : `@huggingface/transformers` v4, construit depuis les octets
//     VÉRIFIÉS de tokenizer.json (aucune résolution de modèle, aucun réseau) ;
//   - inférence : `onnxruntime-node` (module N-API, provider CPU). Aucun moteur
//     web/WASM, aucun CDN.
//   - modèle : dossier local passé en configuration, chaque fichier vérifié
//     par SHA-256 contre `GLINER_MANIFEST` (refus explicite sinon).
// Les imports lourds sont dynamiques : un consommateur regex-only de
// @praxia/pii-detector ne charge jamais onnxruntime.
import { z } from "zod";

import type { GlinerDetectOptions, GlinerDetector } from "./detector.js";
import {
  GLINER_WINDOW_OVERLAP_WORDS,
  GlinerDecodeError,
  decodeSpans,
  encodeGlinerInput,
  greedyFlat,
  splitWords,
  stripFormatChars,
  windowWords,
  type DecodedSpan,
  type TokenEncoder,
} from "./gliner-span.js";
import { GLINER_MANIFEST, getCacheDir, loadVerifiedGlinerModel } from "./model-loader.js";
import type { PiiEntity, PiiType } from "./types.js";

// Labels GLiNER → types Praxia. Le modèle multi_pii a été entraîné avec ces
// labels en anglais, on les ré-utilise tels quels.
const GLINER_LABELS: { gliner: string; praxia: PiiType }[] = [
  { gliner: "person", praxia: "person_name" },
  { gliner: "full name", praxia: "person_name" },
  { gliner: "address", praxia: "address" },
  { gliner: "phone number", praxia: "phone" },
  { gliner: "email", praxia: "email" },
  { gliner: "organization", praxia: "organization" },
  { gliner: "company", praxia: "organization" },
];

/** Subset des labels à envoyer à GLiNER. */
const ENTITY_PROMPTS: readonly string[] = Array.from(
  new Set(GLINER_LABELS.map((l) => l.gliner)),
);

/** Reverse lookup pour le mapping label → type Praxia. */
const LABEL_TO_TYPE = new Map(GLINER_LABELS.map((l) => [l.gliner, l.praxia]));

/** Labels d'une organisation (`organizationsYield`). */
const ORGANIZATION_LABELS: ReadonlySet<string> = new Set(
  GLINER_LABELS.filter((l) => l.praxia === "organization").map((l) => l.gliner),
);

const WINDOW_OVERLAP_WORDS = GLINER_WINDOW_OVERLAP_WORDS;

const glinerConfigSchema = z.object({
  max_width: z.number().int().positive(),
  max_len: z.number().int().positive(),
  span_mode: z.literal("markerV0"),
  ent_token: z.literal("<<ENT>>"),
  sep_token: z.literal("<<SEP>>"),
});
const addedTokensSchema = z.object({ "<<ENT>>": z.number(), "<<SEP>>": z.number() });
const tokenizerConfigSchema = z
  .object({ tokenizer_class: z.literal("DebertaV2Tokenizer") })
  .passthrough();

export interface GlinerDetectorOptions {
  /** Dossier local du modèle. Défaut : `getCacheDir()` (~/.praxia/models/gliner_multi_pii-v1). */
  modelDir?: string;
  /** Liste de labels GLiNER à utiliser (défaut : tous les labels Praxia mappés). */
  entities?: readonly string[];
}

/** Runtime d'inférence (tokenizer + session ONNX). Injectable pour les tests. */
export interface GlinerRuntime {
  encoder: TokenEncoder;
  maxWidth: number;
  maxWords: number;
  run(input: ReturnType<typeof encodeGlinerInput>): Promise<ArrayLike<number>>;
}

/** Convertit les spans décodés en entités Praxia (labels inconnus ignorés). */
export function toPraxiaEntities(
  spans: ReadonlyArray<Pick<DecodedSpan, "text" | "start" | "end" | "label" | "score">>,
): PiiEntity[] {
  const out: PiiEntity[] = [];
  for (const s of spans) {
    const type = LABEL_TO_TYPE.get(s.label);
    if (!type) continue;
    out.push({
      type,
      method: "gliner",
      start: s.start,
      end: s.end,
      value: s.text,
      confidence: s.score,
    });
  }
  return out;
}

function parseJson(files: Map<string, Buffer>, path: string): unknown {
  const buf = files.get(path);
  if (!buf) throw new Error(`[pii-detector] fichier GLiNER absent après vérification : ${path}`);
  return JSON.parse(buf.toString("utf8"));
}

async function loadRuntime(modelDir: string): Promise<GlinerRuntime> {
  const files = await loadVerifiedGlinerModel(modelDir, GLINER_MANIFEST);
  const cfg = glinerConfigSchema.parse(parseJson(files, "gliner_config.json"));
  const added = addedTokensSchema.parse(parseJson(files, "added_tokens.json"));
  const tokenizerConfig = tokenizerConfigSchema.parse(parseJson(files, "tokenizer_config.json"));

  const { DebertaV2Tokenizer } = await import("@huggingface/transformers");
  const tokenizer = new DebertaV2Tokenizer(parseJson(files, "tokenizer.json"), tokenizerConfig);
  const withSpecials = tokenizer.encode("a");
  const clsId = withSpecials[0];
  const sepId = tokenizer.sep_token_id;
  if (clsId === undefined || withSpecials.at(-1) !== sepId) {
    throw new Error("[pii-detector] tokenizer GLiNER inattendu (CLS/SEP)");
  }
  const encoder: TokenEncoder = {
    clsId,
    sepId,
    encodeWord: (word) => tokenizer.encode(word, { add_special_tokens: false }),
  };
  // Les marqueurs du prompt doivent être des tokens uniques connus du modèle.
  for (const marker of ["<<ENT>>", "<<SEP>>"] as const) {
    const ids = encoder.encodeWord(marker);
    if (ids.length !== 1 || ids[0] !== added[marker]) {
      throw new Error(`[pii-detector] tokenizer GLiNER : marqueur ${marker} non reconnu`);
    }
  }

  const ort = await import("onnxruntime-node");
  const modelBytes = files.get(GLINER_MANIFEST.modelFile);
  if (!modelBytes) throw new Error("[pii-detector] modèle ONNX absent après vérification");
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ["cpu"],
  });
  files.clear(); // libère les octets source (~1,16 Go) une fois la session créée

  const int64 = (data: number[], dims: number[]): InstanceType<typeof ort.Tensor> =>
    new ort.Tensor("int64", BigInt64Array.from(data, (v) => BigInt(v)), dims);

  return {
    encoder,
    maxWidth: cfg.max_width,
    maxWords: cfg.max_len,
    async run(input) {
      const n = input.inputIds.length;
      const feeds = {
        input_ids: int64(input.inputIds, [1, n]),
        attention_mask: int64(input.attentionMask, [1, n]),
        words_mask: int64(input.wordsMask, [1, n]),
        text_lengths: int64([input.textLength], [1, 1]),
        span_idx: int64(input.spanIdx, [1, input.numSpans, 2]),
        span_mask: new ort.Tensor("bool", Uint8Array.from(input.spanMask, Number), [
          1,
          input.numSpans,
        ]),
      };
      const out = await session.run(feeds);
      const logits = out["logits"];
      if (!logits) throw new GlinerDecodeError("logits_shape_mismatch");
      const expected = [1, input.textLength, cfg.max_width];
      const dims = logits.dims;
      if (dims.length !== 4 || expected.some((d, i) => dims[i] !== d)) {
        throw new GlinerDecodeError("logits_shape_mismatch");
      }
      return logits.data as Float32Array;
    },
  };
}

/**
 * Implémentation `GlinerDetector`. Constructeur sans I/O ; le modèle est
 * vérifié puis chargé au 1er `initialize()`/`detect()`, puis gardé résident.
 * Un échec de chargement n'est pas mis en cache (un nouvel essai relit le disque).
 */
export class GlinerDetectorImpl implements GlinerDetector {
  private runtime: GlinerRuntime | null = null;
  private loading: Promise<GlinerRuntime> | null = null;
  private readonly modelDir: string;
  private readonly entities: readonly string[];

  constructor(options: GlinerDetectorOptions = {}) {
    this.modelDir = options.modelDir ?? getCacheDir();
    this.entities = options.entities ?? ENTITY_PROMPTS;
  }

  isReady(): boolean {
    return this.runtime !== null;
  }

  async initialize(): Promise<void> {
    if (this.runtime) return;
    this.loading ??= loadRuntime(this.modelDir).finally(() => {
      this.loading = null;
    });
    this.runtime = await this.loading;
  }

  async detect(text: string, threshold: number, options: GlinerDetectOptions = {}): Promise<PiiEntity[]> {
    await this.initialize();
    const rt = this.runtime;
    if (!rt) throw new Error("[pii-detector] GLiNER runtime failed to initialize");
    const yielding = options.organizationsYield ? ORGANIZATION_LABELS : undefined;
    return detectWithRuntime(text, rt, this.entities, threshold, undefined, yielding);
  }
}

/**
 * Découpe, fenêtrage, inférence et décodage sur un runtime donné (pur hors
 * `rt.run`). Les indices de mots passés au décodage sont absolus (`from + i`).
 */
export async function detectWithRuntime(
  text: string,
  rt: GlinerRuntime,
  entities: readonly string[],
  threshold: number,
  overlap: number = WINDOW_OVERLAP_WORDS,
  yielding?: ReadonlySet<string>,
): Promise<PiiEntity[]> {
  // R5 : le modèle travaille sur le texte sans caractères de format ; les
  // offsets sont ensuite ramenés au texte d'origine.
  const { text: clean, toOriginal } = stripFormatChars(text);
  const words = splitWords(clean);
  if (words.length === 0) return [];

  const spans: DecodedSpan[] = [];
  for (const { from, to } of windowWords(words.length, rt.maxWords, overlap)) {
    const windowText = words.slice(from, to).map((w) => w.text);
    const input = encodeGlinerInput(windowText, entities, rt.encoder, rt.maxWidth);
    if (input.textLength === 0) continue; // fenêtre sans aucun token (que des contrôles)
    const logits = await rt.run(input);
    const indices = input.wordIndices.map((i) => from + i);
    spans.push(...decodeSpans(logits, words, clean, entities, rt.maxWidth, threshold, indices, yielding));
  }
  return toPraxiaEntities(
    greedyFlat(spans, yielding).map((s) => {
      const start = toOriginal[s.start];
      const lastUnit = toOriginal[s.end - 1];
      if (start === undefined || lastUnit === undefined) {
        throw new GlinerDecodeError("span_out_of_range");
      }
      return { ...s, start, end: lastUnit + 1, text: text.slice(start, lastUnit + 1) };
    }),
  );
}

/**
 * Fabrique pratique : crée un détecteur, l'initialise, et le retourne prêt à
 * être branché via `setGlinerDetector(...)`.
 */
export async function createGlinerDetector(
  options: GlinerDetectorOptions = {},
): Promise<GlinerDetectorImpl> {
  const detector = new GlinerDetectorImpl(options);
  await detector.initialize();
  return detector;
}
