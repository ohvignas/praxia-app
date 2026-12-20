// Exécuté DANS le binaire Electron via ELECTRON_RUN_AS_NODE=1, comme le backend (T12).
// Prouve que les dépendances natives de GLiNER se chargent depuis l'emplacement d'où le
// backend les résout : `require` créé à côté de backend-bundle.cjs (argv[2], dans app.asar
// une fois empaqueté ; binaires natifs dans app.asar.unpacked, cf. asarUnpack) :
//   - onnxruntime-node (binding N-API + libonnxruntime.dylib) ;
//   - sharp (binding + libvips, chargé par @huggingface/transformers) ;
//   - @huggingface/transformers lui-même (tokenizer de GLiNER), qui importe les deux.
// Sans argument : résolution depuis packages/desktop.
const { createRequire } = require("node:module");
const path = require("node:path");
try {
  const from = process.argv[2] ? path.resolve(process.argv[2]) : path.join(process.cwd(), "package.json");
  const req = createRequire(from);
  const ort = req("onnxruntime-node");
  if (typeof ort.InferenceSession?.create !== "function") throw new Error("onnxruntime-node : InferenceSession absent");
  const sharp = req("sharp");
  if (typeof sharp !== "function" || !sharp.versions?.vips) throw new Error("sharp : libvips non chargée");
  const transformers = req("@huggingface/transformers");
  if (typeof transformers.AutoTokenizer?.from_pretrained !== "function") throw new Error("@huggingface/transformers : AutoTokenizer absent");
  process.stdout.write(
    `ONNX_RUNTIME_OK ort=${req.resolve("onnxruntime-node")} sharp=${req.resolve("sharp")} vips=${sharp.versions.vips} transformers=${req.resolve("@huggingface/transformers")}\n`,
  );
  process.exit(0);
} catch (err) {
  const msg = err && err.message ? err.message : String(err);
  process.stdout.write(`ONNX_RUNTIME_FAIL ${msg}\n`);
  process.exit(1);
}
