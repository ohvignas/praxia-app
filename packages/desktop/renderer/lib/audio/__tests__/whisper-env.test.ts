import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  WHISPER_MODEL_ID,
  configureWhisperEnv,
  isWhisperModelBundled,
  whisperModelsBaseUrl,
} from "@/lib/audio/whisper-env";

describe("whisper-env", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      location: { href: "http://localhost:5173/#/library" },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pointe localModelPath vers /models/ embarqué", () => {
    expect(whisperModelsBaseUrl()).toBe("http://localhost:5173/models/");
    const env = { localModelPath: "", allowRemoteModels: true, allowLocalModels: false };
    configureWhisperEnv(env);
    expect(env.localModelPath).toBe("http://localhost:5173/models/");
    expect(env.allowRemoteModels).toBe(false);
    expect(env.allowLocalModels).toBe(true);
  });

  it("isWhisperModelBundled vérifie config.json", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    await expect(isWhisperModelBundled()).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      `http://localhost:5173/models/${WHISPER_MODEL_ID}/config.json`,
      { method: "HEAD" },
    );
  });
});
