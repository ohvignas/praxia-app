// Bibliothèque juridique en ligne = seule voie : plus rien ne tourne sur un pack local qu'on ne lit plus.
// Le processus principal ne s'exécute pas hors Electron : on lit le texte de main.ts (comme probe-ipc-guard.test.ts)
// et on vérifie que chaque chemin de maintenance du pack passe d'abord par `legalPackStillUsed`, dont la décision pure
// (`packUpdateCheckApplies`) est testée dans legal-pack-auto-update.test.ts : hors ligne (service désactivé) ou autre
// juridiction, elle vaut true et ces chemins tournent comme avant.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { packUpdateCheckApplies } from "../electron/legal-pack-auto-update";

const main = readFileSync(path.join(__dirname, "..", "electron", "main.ts"), "utf8");

/** Corps d'une fonction de premier niveau : de sa signature à la première accolade fermante en colonne 0. */
function functionBody(signature: string): string {
  const start = main.indexOf(signature);
  expect(start, `signature introuvable : ${signature}`).toBeGreaterThanOrEqual(0);
  const end = main.indexOf("\n}\n", start);
  return main.slice(start, end);
}

/** Bloc « démarrage + 60 s » : le setTimeout qui appelle ensureLegalLibraryStatsSidecar. */
function bootWarmupBlock(): string {
  const anchor = main.indexOf("ensureLegalLibraryStatsSidecar(status.activeDir)");
  expect(anchor).toBeGreaterThan(0);
  const start = main.lastIndexOf("setTimeout(() => {", anchor);
  const end = main.indexOf("}, 60_000);", anchor);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(anchor);
  return main.slice(start, end);
}

const GUARD = "if (!legalPackStillUsed(settings.selectedJurisdictionId))";

describe("garde « bibliothèque en ligne » sur la maintenance du pack local", () => {
  it("(a) checkLegalKnowledgeUpdate : en ligne, réponse « pas de mise à jour » sans lire le manifeste", () => {
    const body = functionBody("async function checkLegalKnowledgeUpdate(");
    const guard = body.indexOf(`${GUARD} return fallback;`);
    expect(guard, "garde absente").toBeGreaterThan(0);
    expect(guard).toBeLessThan(body.indexOf("legalPackManager()"));
    expect(guard).toBeLessThan(body.indexOf("planUpdate("));
    // Même type de retour qu'avant : `fallback` = updateAvailable:false, aucune version cible.
    expect(body).toContain("const fallback: LegalPackUpdateCheck = { currentVersion: null, updateAvailable: false");
  });

  it("(b) démarrage + 60 s : en ligne, ni migration du chiffrement ni sidecar de stats", () => {
    const block = bootWarmupBlock();
    const guard = block.indexOf(`${GUARD} return;`);
    expect(guard, "garde absente").toBeGreaterThan(0);
    expect(guard).toBeLessThan(block.indexOf("migrateLegalPackEncryption("));
    expect(guard).toBeLessThan(block.indexOf("ensureLegalLibraryStatsSidecar("));
    expect(guard).toBeLessThan(block.indexOf("installAdditionalLegalTiersInBackground("));
  });

  it("(c) carte des Réglages et suppression de l'ancien pack : jamais coupées par la garde", () => {
    const status = functionBody("async function getLegalKnowledgeStatus(");
    expect(status).toContain("manager.getStatus(selectedJurisdictionId)");
    expect(status).not.toContain("legalPackStillUsed");
    const removalStatus = functionBody("async function localLegalPackRemovalStatus(");
    expect(removalStatus).toContain("planLocalPackRemoval(");
    expect(removalStatus).not.toContain("!legalPackStillUsed(");
    const remove = functionBody("async function removeLocalLegalPack(");
    expect(remove).toContain("removeLocalPack(");
    expect(remove).not.toContain("!legalPackStillUsed(");
    for (const channel of ["praxia:legal-knowledge-status", "praxia:local-legal-pack-removal-status", "praxia:remove-local-legal-pack"]) {
      expect(main).toContain(`secureIpc.handle("${channel}"`);
    }
  });

  it("(d) hors ligne (service désactivé) ou autre juridiction : la garde laisse passer, comportement inchangé", () => {
    expect(functionBody("function legalPackStillUsed(")).toContain(
      "packUpdateCheckApplies({ jurisdictionId, onlineLibraryInService: legalApiHealthUrl(endpointEnv()) !== null })",
    );
    expect(packUpdateCheckApplies({ jurisdictionId: "FR", onlineLibraryInService: false })).toBe(true);
    expect(packUpdateCheckApplies({ jurisdictionId: "CA-QC", onlineLibraryInService: true })).toBe(true);
    expect(packUpdateCheckApplies({ jurisdictionId: "FR", onlineLibraryInService: true })).toBe(false);
  });

  it("(e) le canal des notes de version de la bibliothèque ne contacte pas le portail pour la France en ligne", () => {
    const start = main.indexOf('secureIpc.handle("praxia:legal-release-notes"');
    expect(start, "gestionnaire introuvable").toBeGreaterThan(0);
    const end = main.indexOf("});", start);
    const handler = main.slice(start, end);
    const guard = handler.indexOf("if (!legalPackStillUsed(jurisdictionId)) return null;");
    expect(guard, "garde absente").toBeGreaterThan(0);
    expect(guard).toBeLessThan(handler.indexOf("fetchReleaseNotes("));
  });
});
