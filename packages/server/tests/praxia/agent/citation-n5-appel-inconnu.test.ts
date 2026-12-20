import { describe, it, expect } from "vitest";
import { historySources, historyToolNames } from "../../../src/api/v1/praxia/agent/citation-sources";
import { c, joined, partChunks, runStream } from "./citation-stream-helpers";

/**
 * N5 : après validation (approbation), le SDK n'émet que `tool-output-available`, sans
 * `tool-input-start`. Un appel inconnu n'est jamais une source et sa sortie est masquée ; le nom
 * est retrouvé dans l'historique du fil quand il y figure.
 */
const RAW = /9999|37 ?%/;

describe("N5 : sortie d'outil sans tool-input-start", () => {
  it("appel inconnu : sortie masquée et jamais source", async () => {
    const out = await runStream([
      c({ type: "tool-output-available", toolCallId: "w6", output: { preview: "l'article L. 9999-1 prévoit 37 %", title: "Note 37 %" } }),
      ...partChunks("text", ["Voir L. 9999-1 et 37 %. Fin."]),
    ]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("nom retrouvé dans le fil : outil d'écriture connu = masqué, jamais source", async () => {
    const messages = [{ role: "assistant", parts: [{ type: "tool-creer_document", toolCallId: "w7", state: "approval-responded", input: { title: "x" } }] }];
    const known = historyToolNames(messages);
    expect(known.get("w7")).toBe("creer_document");
    const out = await runStream(
      [
        c({ type: "tool-output-available", toolCallId: "w7", output: { preview: "L. 9999-1 prévoit 37 %" } }),
        ...partChunks("text", ["Voir L. 9999-1 et 37 %. Fin."]),
      ],
      { knownTools: known },
    );
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("nom retrouvé dans le fil, entrée inconnue : la recopie ne peut pas être retirée = pas une source du flux", async () => {
    const messages = [{ role: "assistant", parts: [{ type: "tool-chercher_bibliotheque_juridique", toolCallId: "r1", state: "input-available", input: {} }] }];
    const out = await runStream(
      [
        c({ type: "tool-output-available", toolCallId: "r1", output: { results: [{ citation: "art. L1234-1", snippet: "Majoration de 25 %" }] } }),
        ...partChunks("text", ["Majoration de 25 % (L. 1234-1). Fin."]),
      ],
      { knownTools: historyToolNames(messages) },
    );
    expect(joined(out, "text")).not.toMatch(/25 %|1234-1/);
  });

  it("outil de lecture connu avec son entrée dans le flux = ajouté aux sources", async () => {
    const out = await runStream([
      c({ type: "tool-input-available", toolCallId: "r2", toolName: "chercher_bibliotheque_juridique", input: { query: "majoration" } }),
      c({ type: "tool-output-available", toolCallId: "r2", output: { results: [{ citation: "art. L1234-1", snippet: "Majoration de 25 %" }] } }),
      ...partChunks("text", ["Majoration de 25 % (L. 1234-1). Fin."]),
    ]);
    expect(joined(out, "text")).toBe("Majoration de 25 % (L. 1234-1). Fin.");
  });

  it("historySources : exclut aussi les outils d'écriture passés par le routeur (writeToolNames)", () => {
    const messages = [
      { role: "assistant", parts: [{ type: "tool-mon_outil_ecriture", output: { preview: "L. 9999-1 prévoit 37 %" } }] },
      { role: "assistant", parts: [{ type: "tool-chercher_dossier", output: { r: "25 %" } }] },
    ];
    const seed = historySources(messages, new Set(["mon_outil_ecriture"]))
      .map((source) => (typeof source === "string" ? source : source.text))
      .join("\n");
    expect(seed).not.toMatch(RAW);
    expect(seed).toContain("25 %");
  });
});
