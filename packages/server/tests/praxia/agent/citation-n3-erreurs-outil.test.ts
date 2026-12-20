import { describe, it, expect } from "vitest";
import { c, runStream } from "./citation-stream-helpers";

/**
 * N3 : les erreurs d'outil ne sont JAMAIS relayées brutes : ni `input`, ni `errorText` (qui contient
 * souvent la valeur). Uniquement un message générique.
 */
const RAW = /9999|37 ?%/;

describe("N3 : erreurs d'outil génériques", () => {
  it("tool-input-error (creer_document sans title) : ni input ni errorText bruts", async () => {
    const out = await runStream([
      c({
        type: "tool-input-error",
        toolCallId: "e1",
        toolName: "creer_document",
        input: { body: "l'article L. 9999-1 prévoit 37 %" },
        errorText: "Invalid input: title requis ; body=\"l'article L. 9999-1 prévoit 37 %\"",
      }),
      c({ type: "finish" }),
    ]);
    const err = out.find((x) => x.type === "tool-input-error") as unknown as { errorText: string; toolCallId: string };
    expect(err.toolCallId).toBe("e1");
    expect(typeof err.errorText).toBe("string");
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("tool-input-error d'un outil de lecture : même traitement", async () => {
    const out = await runStream([
      c({ type: "tool-input-error", toolCallId: "e2", toolName: "chercher_bibliotheque_juridique", input: { query: "L. 9999-1 37 %" }, errorText: "bad 37 %" }),
      c({ type: "finish" }),
    ]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("tool-output-error (outil d'écriture ou non) : errorText générique", async () => {
    for (const name of ["creer_document", "envoyer_email", "chercher_dans_ce_dossier"]) {
      const out = await runStream([
        c({ type: "tool-input-start", toolCallId: "e3", toolName: name }),
        c({ type: "tool-output-error", toolCallId: "e3", errorText: "échec : L. 9999-1 prévoit 37 %" }),
        c({ type: "finish" }),
      ]);
      expect(JSON.stringify(out), name).not.toMatch(RAW);
      expect(out.some((x) => x.type === "tool-output-error")).toBe(true);
    }
  });
});
