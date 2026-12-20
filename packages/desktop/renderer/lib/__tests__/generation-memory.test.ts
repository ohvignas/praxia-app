import { beforeEach, describe, expect, it, vi } from "vitest";

const listMock = vi.fn();
const putMock = vi.fn((..._args: unknown[]) => Promise.resolve({}));
vi.mock("@/lib/api/caseGenerations", () => ({
  listCaseGenerations: (...a: unknown[]) => listMock(...a),
  putCaseGeneration: (...a: unknown[]) => putMock(...a),
}));

import {
  clearGenerationMemory,
  loadCaseGenerations,
  saveGeneration,
  purgeLegacyGenerationStorage,
  readGeneration,
  writeGeneration,
} from "../generation-memory";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearGenerationMemory();
});

describe("generation-memory", () => {
  it("garde le texte en mémoire, jamais dans le stockage du navigateur", () => {
    writeGeneration("analysis:c1:synthesis", { content: "Texte", sources: [], generatedAt: 1 });
    expect(readGeneration("analysis:c1:synthesis")?.content).toBe("Texte");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("purge les anciennes clés praxia:analysis:* et praxia:conclusions:* des deux stockages", () => {
    localStorage.setItem("praxia:analysis:c1:synthesis", "{}");
    localStorage.setItem("praxia:conclusions:c1", "{}");
    localStorage.setItem("praxia:theme", "dark");
    sessionStorage.setItem("praxia:conclusions:c2", "{}");
    sessionStorage.setItem("praxia:analysis:c2:strengths", "{}");
    sessionStorage.setItem("autre", "x");
    purgeLegacyGenerationStorage();
    expect(localStorage.getItem("praxia:analysis:c1:synthesis")).toBeNull();
    expect(localStorage.getItem("praxia:conclusions:c1")).toBeNull();
    expect(localStorage.getItem("praxia:theme")).toBe("dark");
    expect(sessionStorage.getItem("praxia:conclusions:c2")).toBeNull();
    expect(sessionStorage.getItem("praxia:analysis:c2:strengths")).toBeNull();
    expect(sessionStorage.getItem("autre")).toBe("x");
  });

  it("loadCaseGenerations : un seul appel par affaire, n'écrase pas une génération en mémoire, réessaie après échec", async () => {
    listMock.mockReset();
    listMock.mockRejectedValueOnce(new Error("hors ligne"));
    await loadCaseGenerations("c1");
    listMock.mockResolvedValue({
      data: [
        { kind: "synthesis", content: "serveur", sources: [], generated_at: "2026-11-13T10:00:00.000Z", updated_at: "x" },
        { kind: "conclusions", content: "brouillon", sources: [], generated_at: "2026-11-13T10:00:00.000Z", updated_at: "x" },
      ],
    });
    writeGeneration("analysis:c1:synthesis", { content: "local", sources: [], generatedAt: 1 });
    await loadCaseGenerations("c1");
    await loadCaseGenerations("c1");
    expect(listMock).toHaveBeenCalledTimes(2);
    expect(readGeneration("analysis:c1:synthesis")?.content).toBe("local");
    expect(readGeneration("conclusions:c1")?.content).toBe("brouillon");
  });

  it("saveGeneration : renvoie true si enregistré, false si le serveur refuse (le texte reste en mémoire)", async () => {
    putMock.mockResolvedValueOnce({});
    expect(await saveGeneration("c2", "strengths", { content: "ok", sources: [], generatedAt: 1 })).toBe(true);
    putMock.mockRejectedValueOnce(new Error("500"));
    expect(await saveGeneration("c2", "strengths", { content: "ko", sources: [], generatedAt: 2 })).toBe(false);
    expect(readGeneration("analysis:c2:strengths")?.content).toBe("ko");
  });
});
