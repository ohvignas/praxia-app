import { describe, expect, it } from "vitest";

import { aggregateInflightModels } from "../useDownloadProgress";

describe("aggregateInflightModels", () => {
  it("retourne null quand aucun modèle n'est en vol", () => {
    expect(aggregateInflightModels(new Map())).toBeNull();
  });

  it("un seul modèle : percent = sa progression, count = 1", () => {
    const agg = aggregateInflightModels(new Map([["qwen3.5:4b", 37]]));
    expect(agg).toEqual({ percent: 37, count: 1 });
  });

  it("deux modèles concurrents : percent = moyenne, count = 2 (dé-vibration)", () => {
    const agg = aggregateInflightModels(
      new Map([
        ["qwen3.5:4b", 80],
        ["bge-m3:latest", 20],
      ]),
    );
    expect(agg).toEqual({ percent: 50, count: 2 });
  });
});
