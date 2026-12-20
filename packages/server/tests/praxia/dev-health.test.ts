import { afterEach, describe, expect, it, vi } from "vitest";

import { handleHealth } from "../../src/api/v1/praxia/health.js";
import { makePraxiaMockContext } from "../../test-fixtures/mock-context.js";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.unstubAllGlobals();
});

describe("dev server health", () => {
  it("reports real local runtime checks without POC mock labels", async () => {
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434";
    process.env.ANYTHINGLLM_API_BASE = "http://127.0.0.1:3002/api";
    process.env.PRAXIA_ENABLE_REAL_SECURITY = "true";
    process.env.PRAXIA_DATA_DIR = "/tmp/praxia-test-data";

    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleHealth(makePraxiaMockContext({ requireAuth: false }));

    expect(response.ok).toBe(true);
    if (!response.ok) return;

    expect(response.body.status).toBe("degraded");
    expect(response.body.checks.map((check) => check.message ?? "").join("\n")).not.toContain("mock");
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:11434/api/version", expect.any(Object));
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:3002/api/ping", expect.any(Object));
  });
});
