import { createHash } from "node:crypto";

import type { PraxiaDocumentBlock, PraxiaDocumentChunk } from "./document-model.js";

const TARGET_TOKENS = 900;
const MAX_TOKENS = 1400;
const OVERLAP_TOKENS = 100;

export interface ChunkerInput {
  documentId: string;
  caseId: string;
  sourceRootName: string;
  sourceRelativePath: string;
  blocks: PraxiaDocumentBlock[];
  sha256: string;
}

export function chunkDocument(input: ChunkerInput): PraxiaDocumentChunk[] {
  const { blocks, documentId, caseId, sourceRootName, sourceRelativePath, sha256 } = input;
  if (blocks.length === 0) return [];

  const chunks: PraxiaDocumentChunk[] = [];
  let currentBlocks: PraxiaDocumentBlock[] = [];
  let currentTokens = 0;
  let chunkIndex = 0;

  function flushChunk() {
    if (currentBlocks.length === 0) return;
    const text = currentBlocks.map((b) => b.text).join("\n\n");
    if (text.trim().length === 0) {
      currentBlocks = [];
      currentTokens = 0;
      return;
    }

    const firstBlock = currentBlocks[0]!;
    const lastBlock = currentBlocks[currentBlocks.length - 1]!;
    const pageStart = findMinPage(currentBlocks);
    const pageEnd = findMaxPage(currentBlocks);
    const headingPath = firstBlock.headingPath.length > 0 ? firstBlock.headingPath : lastBlock.headingPath;

    const id = deterministicId(documentId, chunkIndex);
    chunks.push({
      id,
      caseId,
      documentId,
      sourceRootName,
      sourceRelativePath,
      pageStart,
      pageEnd,
      headingPath,
      text,
      tokenEstimate: estimateTokens(text),
      sha256,
    });
    chunkIndex++;

    // Overlap : reprendre la FIN du chunk (continuité avec le chunk suivant), sur
    // une frontière de mot, quel que soit le type du dernier bloc (paragraphe,
    // table, liste…). L'ancienne version ne reprenait que le DÉBUT du dernier
    // paragraphe, et rien du tout si le chunk finissait sur une table/liste.
    const overlapText = tailOverlap(text, OVERLAP_TOKENS);
    if (overlapText.length > 0) {
      currentBlocks = [{
        ...lastBlock,
        kind: "paragraph",
        text: overlapText,
        markdown: overlapText,
        id: `${lastBlock.id}-overlap`,
      }];
      currentTokens = estimateTokens(overlapText);
    } else {
      currentBlocks = [];
      currentTokens = 0;
    }
  }

  for (const block of blocks) {
    const blockTokens = estimateTokens(block.text);
    if (block.text.trim().length === 0) continue;

    if (block.kind === "heading" && currentBlocks.length > 0) {
      flushChunk();
    }

    if (block.kind === "table" && blockTokens <= MAX_TOKENS) {
      if (currentTokens > 0 && currentTokens + blockTokens > MAX_TOKENS) {
        flushChunk();
      }
      currentBlocks.push(block);
      currentTokens += blockTokens;
      continue;
    }

    if (currentTokens + blockTokens > MAX_TOKENS && currentBlocks.length > 0) {
      flushChunk();
    }

    if (blockTokens > MAX_TOKENS) {
      if (currentBlocks.length > 0) flushChunk();
      const subChunks = splitLargeBlock(block, TARGET_TOKENS);
      for (const sub of subChunks) {
        currentBlocks = [sub];
        currentTokens = estimateTokens(sub.text);
        flushChunk();
      }
      continue;
    }

    currentBlocks.push(block);
    currentTokens += blockTokens;

    if (currentTokens >= TARGET_TOKENS) {
      flushChunk();
    }
  }

  flushChunk();
  return chunks;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.round(text.length / 4));
}

/** Reprend la fin du texte d'un chunk (≈ overlapTokens), coupée sur une frontière de mot. */
function tailOverlap(text: string, overlapTokens: number): string {
  const maxChars = overlapTokens * 4;
  if (text.length <= maxChars) return "";
  const tail = text.slice(text.length - maxChars);
  const firstSpace = tail.indexOf(" ");
  return (firstSpace >= 0 ? tail.slice(firstSpace + 1) : tail).trim();
}

function findMinPage(blocks: PraxiaDocumentBlock[]): number | null {
  let min: number | null = null;
  for (const b of blocks) {
    if (b.pageNumber !== null && (min === null || b.pageNumber < min)) {
      min = b.pageNumber;
    }
  }
  return min;
}

function findMaxPage(blocks: PraxiaDocumentBlock[]): number | null {
  let max: number | null = null;
  for (const b of blocks) {
    if (b.pageNumber !== null && (max === null || b.pageNumber > max)) {
      max = b.pageNumber;
    }
  }
  return max;
}

function deterministicId(documentId: string, index: number): string {
  const hash = createHash("sha256").update(`${documentId}:${index}`).digest("hex").slice(0, 16);
  return `chunk-${hash}`;
}

function splitLargeBlock(block: PraxiaDocumentBlock, targetTokens: number): PraxiaDocumentBlock[] {
  const words = block.text.split(/\s+/);
  const targetWords = targetTokens * 4 / 5;
  const parts: PraxiaDocumentBlock[] = [];
  let partIndex = 0;

  for (let i = 0; i < words.length; i += Math.floor(targetWords)) {
    const slice = words.slice(i, i + Math.floor(targetWords));
    const text = slice.join(" ");
    if (text.trim().length === 0) continue;
    parts.push({
      ...block,
      id: `${block.id}-part${partIndex}`,
      text,
      markdown: text,
    });
    partIndex++;
  }

  return parts;
}

export function blocksFromMarkdown(documentId: string, markdown: string, _doclingJson?: unknown): PraxiaDocumentBlock[] {
  const blocks: PraxiaDocumentBlock[] = [];
  const lines = markdown.split("\n");
  let currentHeadingPath: string[] = [];
  let currentText = "";
  let blockIndex = 0;

  function flush(kind: PraxiaDocumentBlock["kind"] = "paragraph") {
    const text = currentText.trim();
    if (text.length === 0) {
      currentText = "";
      return;
    }
    blocks.push({
      id: `${documentId}-block-${blockIndex}`,
      documentId,
      pageNumber: null,
      kind,
      text,
      markdown: text,
      headingPath: [...currentHeadingPath],
    });
    blockIndex++;
    currentText = "";
  }

  for (const line of lines) {
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (headingMatch) {
      flush();
      const level = headingMatch[1]!.length;
      const title = headingMatch[2]!.trim();
      currentHeadingPath = currentHeadingPath.slice(0, level - 1);
      currentHeadingPath.push(title);
      blocks.push({
        id: `${documentId}-block-${blockIndex}`,
        documentId,
        pageNumber: null,
        kind: "heading",
        text: title,
        markdown: line,
        headingPath: [...currentHeadingPath],
      });
      blockIndex++;
      continue;
    }

    if (line.startsWith("|") && line.includes("|")) {
      if (currentText.trim() && !currentText.trim().startsWith("|")) {
        flush();
      }
      currentText += (currentText ? "\n" : "") + line;
      continue;
    }

    if (line.trim() === "" && currentText.trim().startsWith("|")) {
      flush("table");
      continue;
    }

    if (line.trim() === "") {
      flush();
      continue;
    }

    currentText += (currentText ? "\n" : "") + line;
  }

  if (currentText.trim().startsWith("|")) {
    flush("table");
  } else {
    flush();
  }

  return blocks;
}
