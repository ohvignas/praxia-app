import { describe, expect, it } from "vitest";
import { detectRegex } from "../src/regex-detector.js";
import { luhnCheck } from "../src/patterns/common.js";

describe("luhnCheck", () => {
  it("accepts well-known Luhn-valid numbers", () => {
    expect(luhnCheck("4532015112830366")).toBe(true); // Visa test
    expect(luhnCheck("79927398713")).toBe(true); // wiki canonical example
  });

  it("rejects Luhn-invalid numbers", () => {
    expect(luhnCheck("4532015112830367")).toBe(false);
    expect(luhnCheck("1234567890")).toBe(false);
  });

  it("rejects non-digit input", () => {
    expect(luhnCheck("abc")).toBe(false);
    expect(luhnCheck("")).toBe(false);
  });
});

describe("detectRegex — email", () => {
  it("detects a plain email", () => {
    const r = detectRegex("Contactez maitre.dupont@cabinet-dupont.fr pour suite");
    expect(r).toHaveLength(1);
    expect(r[0]?.type).toBe("email");
    expect(r[0]?.value).toBe("maitre.dupont@cabinet-dupont.fr");
  });

  it("detects multiple emails in same text", () => {
    const r = detectRegex("a@x.io, b@y.com");
    expect(r.filter((e) => e.type === "email")).toHaveLength(2);
  });
});

describe("detectRegex — SIRET (FR)", () => {
  it("detects valid SIRET with Luhn", () => {
    // 732 829 320 00074 = Carrefour SA SIRET (réel, donc Luhn-valid)
    const r = detectRegex("SIRET du cabinet : 73282932000074");
    const siret = r.find((e) => e.type === "siret");
    expect(siret).toBeDefined();
    expect(siret?.value.replace(/\s/g, "")).toBe("73282932000074");
    expect(siret?.confidence).toBe(1);
  });

  it("rejects 14-digit string with invalid Luhn", () => {
    const r = detectRegex("Faux numéro : 12345678901234");
    expect(r.find((e) => e.type === "siret")).toBeUndefined();
  });

  it("detects SIRET with space separators", () => {
    const r = detectRegex("732 829 320 00074 (Luhn OK)");
    expect(r.find((e) => e.type === "siret")).toBeDefined();
  });
});

describe("detectRegex — SIREN (FR)", () => {
  it("detects valid SIREN", () => {
    const r = detectRegex("SIREN : 732 829 320");
    const siren = r.find((e) => e.type === "siren");
    expect(siren).toBeDefined();
  });

  it("does not match invalid 9-digit", () => {
    const r = detectRegex("Numéro : 123456789");
    expect(r.find((e) => e.type === "siren")).toBeUndefined();
  });
});

describe("detectRegex — NIR (FR sécurité sociale)", () => {
  it("detects a Luhn-valid NIR (mod-97 checksum)", () => {
    // body=1851275116999 → mod 97 = 51 → clé = 97 - 51 = 46
    // (homme, déc. 1985, dépt 75, commune 116, ordre 999)
    const text = "NIR : 1 85 12 75 116 999 46";
    const r = detectRegex(text);
    const nir = r.find((e) => e.type === "nir");
    expect(nir).toBeDefined();
    expect(nir?.confidence).toBe(1);
  });

  it("rejects NIR with wrong checksum", () => {
    const r = detectRegex("Faux : 1 85 12 75 116 999 99");
    expect(r.find((e) => e.type === "nir")).toBeUndefined();
  });
});

describe("detectRegex — RG (FR rôle)", () => {
  it("detects RG number", () => {
    const r = detectRegex("Voir affaire RG 23/01234 chambre civile");
    const rg = r.find((e) => e.type === "rg_number");
    expect(rg).toBeDefined();
    expect(rg?.value).toMatch(/RG\s?23\/01234/);
  });
});

describe("detectRegex — Phone FR", () => {
  it("detects a French landline with spaces", () => {
    const r = detectRegex("Appelez-moi au 01 42 86 12 34");
    expect(r.find((e) => e.type === "phone")).toBeDefined();
  });

  it("detects with +33", () => {
    const r = detectRegex("Mob: +33 6 12 34 56 78");
    expect(r.find((e) => e.type === "phone")).toBeDefined();
  });
});

describe("detectRegex — IBAN", () => {
  it("detects French IBAN with spaces", () => {
    const r = detectRegex("Compte : FR76 3000 6000 0112 3456 7890 189");
    const iban = r.find((e) => e.type === "iban");
    expect(iban).toBeDefined();
    expect(iban?.value).toMatch(/^FR76/);
  });
});

describe("detectRegex — NAS (Canada)", () => {
  it("detects a Luhn-valid NAS (filter pour désambiguer du SIREN FR)", () => {
    // 130 692 544 : Luhn-valid, commence par 1 (pas 0 ni 8). Syntaxiquement
    // identique à un SIREN ; en pratique le pack métier choisit FR ou QC.
    const r = detectRegex("NAS : 130 692 544", { types: ["nas"] });
    expect(r.find((e) => e.type === "nas")).toBeDefined();
  });

  it("rejects NAS starting with 0", () => {
    const r = detectRegex("Faux NAS : 046 454 286", { types: ["nas"] });
    expect(r.find((e) => e.type === "nas")).toBeUndefined();
  });

  it("rejects NAS starting with 8", () => {
    // 800 000 002 — Luhn-valid mais premier chiffre 8 = invalide par règle NAS
    const r = detectRegex("Bidon : 800 000 002", { types: ["nas"] });
    expect(r.find((e) => e.type === "nas")).toBeUndefined();
  });
});

describe("detectRegex — RAMQ (Québec)", () => {
  it("detects a well-formed RAMQ", () => {
    // DUPO 8506 1234 → MM=06 (homme) ok
    const r = detectRegex("Carte RAMQ : DUPO 8506 1234");
    expect(r.find((e) => e.type === "ramq")).toBeDefined();
  });

  it("rejects invalid month", () => {
    // Pattern regex already constrains month digits, so a non-RAMQ-looking string won't match.
    const r = detectRegex("DUPO 8513 1234");
    expect(r.find((e) => e.type === "ramq")).toBeUndefined();
  });

  it("accepts female RAMQ month offset 51-62", () => {
    const r = detectRegex("Carte RAMQ : DUPO 8551 1234");
    expect(r.find((e) => e.type === "ramq")).toBeDefined();
  });
});

describe("detectRegex — NEQ (Québec)", () => {
  it("detects a valid NEQ starting with 1 or 2", () => {
    const r = detectRegex("NEQ : 1175423169", { types: ["neq"] });
    expect(r.find((e) => e.type === "neq")).toBeDefined();
  });

  it("rejects NEQ that starts with another digit", () => {
    const r = detectRegex("NEQ : 3175423169", { types: ["neq"] });
    expect(r.find((e) => e.type === "neq")).toBeUndefined();
  });
});

describe("detectRegex — overlap handling", () => {
  it("keeps the longer entity when two patterns match overlapping regions", () => {
    // "73282932000074" is 14 digits = SIRET; but 9 first digits are SIREN.
    // detector must keep SIRET (14 > 9) and drop SIREN duplicate.
    const r = detectRegex("Numéro entreprise : 73282932000074");
    const types = r.map((e) => e.type);
    expect(types).toContain("siret");
    expect(types).not.toContain("siren");
  });
});

describe("detectRegex — filtering by types", () => {
  it("returns only requested types", () => {
    const text = "a@b.co et tél 01 42 86 12 34";
    const r = detectRegex(text, { types: ["email"] });
    expect(r.every((e) => e.type === "email")).toBe(true);
    expect(r).toHaveLength(1);
  });
});
