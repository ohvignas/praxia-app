import { describe, expect, it } from "vitest";

import {
  buildFeeNoteMarkdown,
  checkFeeNote,
  formatEurosFr,
  formatPercentFr,
  isRealDay,
} from "../../src/exports/fees.js";
import type { DocxHeader } from "../../src/exports/markdown-to-docx.js";
import type { FeeAgreement } from "../../src/persistence/fee-agreement-store.js";
import type { TimeEntry } from "../../src/persistence/time-entry-store.js";

/** Les montants Intl utilisent des espaces insécables : on compare avec des espaces ordinaires. */
const plain = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");

const HEADER: DocxHeader = {
  cabinetName: "Cabinet Test",
  caseReference: "AFF-2026-007",
  court: null,
  clientName: "Mme Durand",
  clientRole: null,
  opposingParty: null,
  opposingCounsel: null,
  title: "Note d'honoraires",
};

let seq = 0;
function entry(over: Partial<TimeEntry>): TimeEntry {
  seq += 1;
  return {
    id: `e${seq}`,
    cabinet_id: "cab-1",
    case_id: "case-1",
    work_date: "2026-11-03",
    minutes: 60,
    description: "Étude du dossier",
    billable: true,
    created_at: `2026-11-03T10:00:0${seq % 10}.000Z`,
    ...over,
  };
}

function agreement(over: Partial<FeeAgreement> = {}): FeeAgreement {
  return {
    case_id: "case-1",
    cabinet_id: "cab-1",
    mode: "horaire",
    hourly_rate_cents: 20000,
    flat_fee_cents: null,
    success_fee_pct: null,
    vat_rate_pct: 20,
    signed_at: null,
    notes: null,
    updated_at: "2026-11-01T10:00:00.000Z",
    ...over,
  };
}

const FROM = "2026-11-01";
const TO = "2026-11-30";

const entries = (): TimeEntry[] => [
  entry({ work_date: "2026-11-05", minutes: 30, description: "Appel au client" }),
  entry({ work_date: "2026-11-03", minutes: 60, description: "Étude du dossier" }),
  entry({ work_date: "2026-11-06", minutes: 45, description: "Déplacement au greffe", billable: false }),
  entry({ work_date: "2026-10-30", minutes: 120, description: "Hors période" }),
];

const note = (e: TimeEntry[], a: FeeAgreement, from = FROM, to = TO, includeFlatFee?: boolean) =>
  plain(
    buildFeeNoteMarkdown({
      entries: e,
      agreement: a,
      from,
      to,
      header: HEADER,
      ...(includeFlatFee !== undefined ? { includeFlatFee } : {}),
    }),
  );

describe("formatEurosFr / formatPercentFr", () => {
  it("montants fr-FR en centimes, jamais de flottant", () => {
    expect(plain(formatEurosFr(30000))).toBe("300,00 €");
    expect(plain(formatEurosFr(5))).toBe("0,05 €");
    expect(plain(formatEurosFr(123456789))).toBe("1 234 567,89 €");
  });
  it("pourcentages à virgule française", () => {
    expect(plain(formatPercentFr(20))).toBe("20 %");
    expect(plain(formatPercentFr(5.5))).toBe("5,5 %");
  });
});

describe("isRealDay", () => {
  it("accepte une vraie date, refuse le reste", () => {
    expect(isRealDay("2026-11-30")).toBe(true);
    expect(isRealDay("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-30", "2027-02-29", "2026-13-01", "2026-00-10", "2026-1-5", "26-11-01", "", "2026-11-01T00:00", "abcd-ef-gh"]) {
      expect(isRealDay(bad)).toBe(false);
    }
  });
});

describe("checkFeeNote", () => {
  it("aucune convention", () => {
    expect(checkFeeNote({ entries: [], agreement: null, from: FROM, to: TO })).toBe(
      "Renseignez d'abord la convention d'honoraires.",
    );
  });
  it("honoraire de résultat : note à part", () => {
    expect(checkFeeNote({ entries: entries(), agreement: agreement({ mode: "resultat" }), from: FROM, to: TO })).toBe(
      "La note d'un honoraire de résultat se rédige à part.",
    );
  });
  it("horaire et mixte sans taux", () => {
    for (const mode of ["horaire", "mixte"] as const) {
      expect(
        checkFeeNote({ entries: entries(), agreement: agreement({ mode, hourly_rate_cents: null }), from: FROM, to: TO }),
      ).toBe("Renseignez le taux horaire dans la convention.");
    }
  });
  it("période sans temps facturable : horaire, mixte sans forfait, mixte forfait exclu (défaut)", () => {
    const none = [entry({ billable: false }), entry({ work_date: "2026-10-01" })];
    const msg = "Aucun temps facturable sur cette période.";
    const mixteFlat = agreement({ mode: "mixte", flat_fee_cents: 50000 });
    expect(checkFeeNote({ entries: none, agreement: agreement(), from: FROM, to: TO })).toBe(msg);
    expect(checkFeeNote({ entries: none, agreement: agreement({ mode: "mixte" }), from: FROM, to: TO })).toBe(msg);
    expect(checkFeeNote({ entries: none, agreement: mixteFlat, from: FROM, to: TO })).toBe(msg);
    expect(checkFeeNote({ entries: none, agreement: mixteFlat, from: FROM, to: TO, includeFlatFee: true })).toBeNull();
  });
  it("I-4 forfait exclu de la note : rien à facturer", () => {
    expect(
      checkFeeNote({
        entries: entries(),
        agreement: agreement({ mode: "forfait", flat_fee_cents: 120000 }),
        from: FROM,
        to: TO,
        includeFlatFee: false,
      }),
    ).toBe("Rien à facturer : le forfait est exclu de cette note.");
  });
  it("forfait : le forfait suffit, sans saisie ; sans forfait renseigné → message", () => {
    expect(checkFeeNote({ entries: [], agreement: agreement({ mode: "forfait", flat_fee_cents: 120000 }), from: FROM, to: TO })).toBeNull();
    expect(checkFeeNote({ entries: [], agreement: agreement({ mode: "forfait", flat_fee_cents: null }), from: FROM, to: TO })).toBe(
      "Renseignez le forfait dans la convention.",
    );
  });
  it("note valide → null", () => {
    expect(checkFeeNote({ entries: entries(), agreement: agreement(), from: FROM, to: TO })).toBeNull();
  });
});

describe("buildFeeNoteMarkdown", () => {
  it("horaire : 60 + 30 min à 200 € → 300,00 € HT, TVA 60,00 €, total 360,00 € ; exclut le non facturable et le hors période", () => {
    const md = note(entries(), agreement());
    expect(md).toContain("# NOTE D'HONORAIRES");
    expect(md).toContain("AFF-2026-007");
    expect(md).toContain("Mme Durand");
    expect(md).toContain("Période : du 1er novembre 2026 au 30 novembre 2026");
    expect(md).toContain("| Date | Description | Durée | Montant HT |");
    expect(md).toContain("| 3 novembre 2026 | Étude du dossier | 1 h | 200,00 € |");
    expect(md).toContain("| 5 novembre 2026 | Appel au client | 30 min | 100,00 € |");
    expect(md.indexOf("3 novembre 2026")).toBeLessThan(md.indexOf("5 novembre 2026"));
    expect(md).not.toContain("Déplacement au greffe");
    expect(md).not.toContain("Hors période");
    expect(md).toContain("Sous-total HT : 300,00 €");
    expect(md).toContain("TVA (20 %) : 60,00 €");
    expect(md).toContain("Total TTC : 360,00 €");
  });

  it("sans TVA saisie : « TVA : à compléter », aucun total TTC", () => {
    const md = note(entries(), agreement({ vat_rate_pct: null }));
    expect(md).toContain("Sous-total HT : 300,00 €");
    expect(md).toContain("TVA : à compléter");
    expect(md).not.toContain("Total TTC");
    expect(md).not.toMatch(/TVA \(/);
  });

  it("TVA à 0 % : ligne et total TTC égal au HT", () => {
    const md = note(entries(), agreement({ vat_rate_pct: 0 }));
    expect(md).toContain("TVA (0 %) : 0,00 €");
    expect(md).toContain("Total TTC : 300,00 €");
  });

  it("montant de chaque ligne arrondi au centime, TVA arrondie sur le sous-total", () => {
    // 7 min × 100 € / 60 = 11,666… € → 11,67 € ; 11,67 × 20 % = 2,334 → 2,33 €.
    const md = note([entry({ minutes: 7, description: "Courrier" })], agreement({ hourly_rate_cents: 10000 }));
    expect(md).toContain("| 7 min | 11,67 € |");
    expect(md).toContain("Sous-total HT : 11,67 €");
    expect(md).toContain("TVA (20 %) : 2,33 €");
    expect(md).toContain("Total TTC : 14,00 €");
  });

  it("le sous-total est la somme des lignes affichées", () => {
    const three = [1, 1, 1].map((m) => entry({ minutes: m, description: `ligne ${m}` }));
    // 1 min à 100 € = 1,6667 € → 1,67 € par ligne ; 3 lignes → 5,01 € (et non 5,00 €).
    const md = note(three, agreement({ hourly_rate_cents: 10000, vat_rate_pct: null }));
    expect(md).toContain("Sous-total HT : 5,01 €");
  });

  it("I-4 mixte, par défaut : le forfait n'est pas ajouté (déjà facturé ailleurs)", () => {
    const md = note(entries(), agreement({ mode: "mixte", flat_fee_cents: 50000 }));
    expect(md).not.toContain("Honoraires forfaitaires");
    expect(md).toContain("Sous-total HT : 300,00 €");
  });

  it("mixte, forfait inclus : une ligne « Honoraires forfaitaires » ajoutée au sous-total", () => {
    const md = note(entries(), agreement({ mode: "mixte", flat_fee_cents: 50000 }), FROM, TO, true);
    expect(md).toContain("| — | Honoraires forfaitaires | — | 500,00 € |");
    expect(md).toContain("Sous-total HT : 800,00 €");
    expect(md).toContain("TVA (20 %) : 160,00 €");
    expect(md).toContain("Total TTC : 960,00 €");
  });

  it("mixte sans saisie, forfait inclus : le forfait seul", () => {
    const md = note([], agreement({ mode: "mixte", flat_fee_cents: 50000 }), FROM, TO, true);
    expect(md).toContain("Honoraires forfaitaires");
    expect(md).toContain("Sous-total HT : 500,00 €");
  });

  it("forfait : une ligne forfaitaire, saisies listées pour information sans montant", () => {
    const md = note(entries(), agreement({ mode: "forfait", flat_fee_cents: 120000, hourly_rate_cents: 20000 }));
    expect(md).toContain("| Honoraires forfaitaires | 1 200,00 € |");
    expect(md).toContain("Sous-total HT : 1 200,00 €");
    expect(md).toContain("TVA (20 %) : 240,00 €");
    expect(md).toContain("(pour information)");
    expect(md).toContain("| Date | Description | Durée |");
    expect(md).toContain("| 3 novembre 2026 | Étude du dossier | 1 h |");
    // Les saisies ne sont ni facturées ni valorisées ; le non facturable n'y figure pas non plus.
    expect(md).not.toMatch(/\| 1 h \| [^|]*€/);
    expect(md).not.toContain("Déplacement au greffe");
  });

  it("I-4 forfait : inclus par défaut, et explicitement", () => {
    const a = agreement({ mode: "forfait", flat_fee_cents: 120000 });
    expect(note([], a)).toContain("| Honoraires forfaitaires | 1 200,00 € |");
    expect(note([], a, FROM, TO, true)).toContain("| Honoraires forfaitaires | 1 200,00 € |");
  });

  it("forfait sans aucune saisie : le forfait suffit, pas de tableau d'information", () => {
    const md = note([], agreement({ mode: "forfait", flat_fee_cents: 120000 }));
    expect(md).toContain("| Honoraires forfaitaires | 1 200,00 € |");
    expect(md).not.toContain("pour information");
  });

  it("description : barres, étoiles et retours à la ligne ne cassent ni le tableau ni la mise en forme", () => {
    const md = note([entry({ description: "Appel | *urgent*\nsuite" })], agreement());
    expect(md).toContain("Appel \\| \\*urgent\\* suite");
  });

  it("description vide : tiret", () => {
    expect(note([entry({ description: "  " })], agreement())).toContain("| 3 novembre 2026 | — | 1 h |");
  });

  it("résultat ou convention absente : refuse (garde-fou du builder)", () => {
    expect(() => note(entries(), agreement({ mode: "resultat" }))).toThrow();
  });
});
