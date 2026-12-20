#!/usr/bin/env node
/**
 * Télécharge Whisper (ONNX q4, ~142 Mo) dans public/models/ pour embarquement
 * Vite → dist/models/ → .app. Idempotent : skip si déjà présent et tailles OK.
 */
import { createWriteStream, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { WHISPER_MANIFEST, whisperModelDirFromPublicRoot } from "./whisper-manifest.mjs";

const publicRoot = join(import.meta.dirname, "..", "public");
const modelDir = whisperModelDirFromPublicRoot(publicRoot);

function isValid(path, expectedSize) {
  if (!existsSync(path)) return false;
  if (expectedSize && statSync(path).size !== expectedSize) return false;
  return true;
}

function isCacheReady() {
  return WHISPER_MANIFEST.files.every((f) => isValid(join(modelDir, f.local), f.size));
}

async function downloadFile(file) {
  const target = join(modelDir, file.local);
  if (isValid(target, file.size)) {
    console.log(`[whisper] skip (cached) ${file.remote}`);
    return;
  }
  mkdirSync(dirname(target), { recursive: true });
  const url = `https://huggingface.co/${WHISPER_MANIFEST.repo}/resolve/main/${file.remote}`;
  console.log(`[whisper] download ${file.remote}…`);
  const res = await fetch(url, { headers: { "User-Agent": "praxia-prepare-whisper/1.0" } });
  if (!res.ok || !res.body) {
    throw new Error(`HF download failed ${file.remote}: HTTP ${res.status}`);
  }
  await pipeline(res.body, createWriteStream(target));
  if (file.size && statSync(target).size !== file.size) {
    throw new Error(`Size mismatch ${file.remote}: expected ${file.size}, got ${statSync(target).size}`);
  }
}

async function main() {
  if (isCacheReady()) {
    console.log(`[whisper] ready at ${modelDir}`);
    return;
  }
  mkdirSync(modelDir, { recursive: true });
  for (const file of WHISPER_MANIFEST.files) {
    await downloadFile(file);
  }
  console.log(`[whisper] done — ${WHISPER_MANIFEST.files.length} files in ${modelDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
