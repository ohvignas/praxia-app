import { readFile, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { readTextFileMaybeEncrypted } from "./file-crypto.js";
import { isPathInsideOrEqual, normalizedDir, readCaseDocumentManifest } from "./manifest.js";

interface CaseDocumentFactsOptions {
  dataDir: string;
}

interface AnythingDocumentJson {
  pageContent?: unknown;
}

export function createCaseDocumentFacts(options: CaseDocumentFactsOptions) {
  return {
    async answerQuestion(input: { caseId: string; question: string }): Promise<string | null> {
      if (!isFrenchTaxPaymentQuestion(input.question)) return null;
      const documents = await readCaseDocumentTexts(options.dataDir, input.caseId);
      for (const document of documents) {
        const answer = answerFrenchTaxPayment(document.text, document.name);
        if (answer !== null) return answer;
      }
      return null;
    },
  };
}

function isFrenchTaxPaymentQuestion(question: string): boolean {
  const normalized = normalizeText(question);
  return (
    normalized.includes("impot") &&
    /\b(2025|revenus 2025)\b/.test(normalized) &&
    /\b(paye|payer|payee|reste|solde|montant|combien)\b/.test(normalized)
  );
}

async function readCaseDocumentTexts(dataDir: string, caseId: string): Promise<Array<{ name: string; text: string }>> {
  let manifest: Awaited<ReturnType<typeof readCaseDocumentManifest>>;
  try {
    manifest = await readCaseDocumentManifest(dataDir, caseId);
  } catch {
    return [];
  }

  const texts: Array<{ name: string; text: string }> = [];
  for (const entry of manifest.documents) {
    if (entry.normalizedPath !== null) {
      const normalizedText = await readSafeNormalizedText(dataDir, caseId, entry.normalizedPath);
      if (normalizedText !== null) {
        texts.push({
          name: entry.originalName,
          text: normalizedText,
        });
        continue;
      }
    }

    if (entry.anythingLocation === null) continue;
    const anythingRoot = join(dataDir, "server", "storage", "documents");
    const anythingPath = join(anythingRoot, entry.anythingLocation);
    if (!isPathInsideOrEqual(anythingPath, anythingRoot)) continue;
    try {
      const [realAnythingPath, realAnythingRoot] = await Promise.all([
        realpath(anythingPath),
        realpath(anythingRoot),
      ]);
      if (!isPathInsideOrEqual(realAnythingPath, realAnythingRoot)) continue;
      const documentJson = JSON.parse(await readFile(realAnythingPath, "utf8")) as AnythingDocumentJson;
      if (typeof documentJson.pageContent === "string") {
        texts.push({
          name: entry.originalName,
          text: documentJson.pageContent,
        });
      }
    } catch {
      // Ignore individual documents: the LLM path remains available if no deterministic fact is found.
    }
  }
  return texts;
}

async function readSafeNormalizedText(dataDir: string, caseId: string, normalizedPath: string): Promise<string | null> {
  const normalizedRoot = normalizedDir(dataDir, caseId);
  if (!isAbsolute(normalizedPath) || !isPathInsideOrEqual(normalizedPath, normalizedRoot)) {
    return null;
  }

  try {
    const [realNormalizedPath, realNormalizedRoot] = await Promise.all([
      realpath(normalizedPath),
      realpath(normalizedRoot),
    ]);
    if (!isPathInsideOrEqual(realNormalizedPath, realNormalizedRoot)) {
      return null;
    }
    return await readTextFileMaybeEncrypted(realNormalizedPath);
  } catch {
    return null;
  }
}

function answerFrenchTaxPayment(text: string, documentName: string): string | null {
  const remainingToPay = findMoneyAfterLabel(text, /Somme qu['’]il vous reste à payer/i);
  if (remainingToPay === null) return null;

  return [
    `Dans ${documentName}, le libellé exact est : « Somme qu'il vous reste à payer » : ${remainingToPay}.`,
    "Attention : ce montant est le solde/restant à payer indiqué par l'avis, pas le repère de ligne « 53 ».",
  ].join(" ");
}

function findMoneyAfterLabel(text: string, label: RegExp): string | null {
  const match = label.exec(text);
  if (!match) return null;
  const afterLabel = text.slice(match.index + match[0].length, match.index + match[0].length + 160);
  // eslint-disable-next-line security/detect-unsafe-regex -- input is a bounded 160-char slice (afterLabel); worst-case backtracking is polynomial over a tiny n, not a ReDoS vector.
  const moneyMatch = /([0-9][0-9\s]*(?:,[0-9]{2})?)\s*€/.exec(afterLabel);
  if (!moneyMatch) return null;
  return `${moneyMatch[1]?.replace(/\s+/g, " ").trim()} €`;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}
