// Réidentification d'un flux (T12) : un jeton ⟦E<n>_<sel>⟧ peut arriver coupé entre deux
// morceaux ; il est retenu jusqu'à être complet, puis remplacé. Données fictives.
import { describe, expect, it } from "vitest";
import { createStreamRehydrator } from "../src/index.js";

const MAP = { "⟦E1_0a1b2c3d⟧": "Paul Lemarchand", "⟦E2_0a1b2c3d⟧": "Lemarchand" };

function run(chunks: readonly string[], opts?: { jsonEscape?: boolean }, map: Record<string, string> = MAP) {
  const r = createStreamRehydrator(map, opts);
  const out = chunks.map((c) => r.push(c));
  out.push(r.flush());
  return out;
}

describe("createStreamRehydrator", () => {
  it("rend un texte sans jeton immédiatement", () => {
    expect(run(["Bonjour, ", "maître."])).toEqual(["Bonjour, ", "maître.", ""]);
  });

  it("réidentifie un jeton coupé entre deux morceaux", () => {
    const out = run(["Le client ⟦E1_0a", "1b2c3d⟧ a signé."]);
    expect(out[0]).toBe("Le client ");
    expect(out.join("")).toBe("Le client Paul Lemarchand a signé.");
    expect(out.join("")).not.toContain("⟦");
  });

  it("réidentifie un jeton coupé en trois morceaux, « ⟦ » seul en fin de morceau", () => {
    expect(run(["Voir ⟦", "E2_0a1b", "2c3d⟧."]).join("")).toBe("Voir Lemarchand.");
  });

  it("vide un reste incomplet à la fin du flux", () => {
    expect(run(["fin ⟦E9_"]).join("")).toBe("fin ⟦E9_");
  });

  it("ne retient pas indéfiniment un « ⟦ » qui n'est pas un jeton", () => {
    const out = run(["a ⟦ pas un jeton, juste du texte assez long pour dépasser", " la suite"]);
    expect(out[0]).toBe("a ⟦ pas un jeton, juste du texte assez long pour dépasser");
  });

  it("échappe la valeur pour un contexte JSON (arguments d'outil)", () => {
    const map = { "⟦E1_0a1b2c3d⟧": 'Paul "Polo" Lemarchand' };
    const out = run(['{"nom":"⟦E1_0a', '1b2c3d⟧"}'], { jsonEscape: true }, map).join("");
    expect(JSON.parse(out)).toEqual({ nom: 'Paul "Polo" Lemarchand' });
  });
});
