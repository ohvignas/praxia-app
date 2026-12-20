import { describe, expect, it } from "vitest";

import { handleGetScore } from "../../src/api/v1/praxia/score.js";
import { handleHealth } from "../../src/api/v1/praxia/health.js";
import { makePraxiaCtx } from "./_fixtures.js";

describe("handleGetScore", () => {
  it("retourne le score 0-100", async () => {
    const r = await handleGetScore("valid-token", makePraxiaCtx());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.score).toBe(87);
      expect(r.body.period).toBe("month");
    }
  });

  it("401 sans token", async () => {
    const r = await handleGetScore(null, makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });
});

describe("handleHealth", () => {
  it("pas d'auth requise", async () => {
    const r = await handleHealth(makePraxiaCtx());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.status).toBe("ok");
  });

  it("retourne status=down + audit_chain check si health.check throw", async () => {
    const ctx = makePraxiaCtx();
    ctx.health.check.mockRejectedValueOnce(new Error("disk full"));
    const r = await handleHealth(ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.status).toBe("down");
      expect(r.body.checks[0]?.message).toContain("disk full");
    }
  });
});
