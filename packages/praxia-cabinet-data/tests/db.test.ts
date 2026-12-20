import { describe, it, expect, afterEach } from "vitest";
import { openCabinetDbFromEnv } from "../src/db.js";

describe("openCabinetDbFromEnv", () => {
  const prevKey = process.env.PRAXIA_DB_KEY;
  const prevDir = process.env.PRAXIA_DATA_DIR;

  afterEach(() => {
    if (prevKey === undefined) delete process.env.PRAXIA_DB_KEY;
    else process.env.PRAXIA_DB_KEY = prevKey;
    if (prevDir === undefined) delete process.env.PRAXIA_DATA_DIR;
    else process.env.PRAXIA_DATA_DIR = prevDir;
  });

  it("échoue si PRAXIA_DB_KEY absent", () => {
    delete process.env.PRAXIA_DB_KEY;
    delete process.env.PRAXIA_DATA_DIR;
    expect(() => openCabinetDbFromEnv()).toThrow(/PRAXIA_DB_KEY/);
  });

  it("échoue si PRAXIA_DATA_DIR absent", () => {
    process.env.PRAXIA_DB_KEY = "a".repeat(64);
    delete process.env.PRAXIA_DATA_DIR;
    expect(() => openCabinetDbFromEnv()).toThrow(/PRAXIA_DATA_DIR/);
  });
});
