import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isGenerationRunning } from "@/lib/generation-activity";

import type { StreamChatCallbacks } from "@/lib/api/chat";

const streamChatMock = vi.fn();
vi.mock("@/lib/api/chat", () => ({
  streamChat: (...args: unknown[]) => streamChatMock(...args),
}));

const listCaseGenerationsMock = vi.fn();
const putCaseGenerationMock = vi.fn();
vi.mock("@/lib/api/caseGenerations", () => ({
  listCaseGenerations: (...args: unknown[]) => listCaseGenerationsMock(...args),
  putCaseGeneration: (...args: unknown[]) => putCaseGenerationMock(...args),
}));

import { analysisContext, useCaseAnalysis } from "../useCaseAnalysis";
import { clearGenerationMemory, readGeneration } from "@/lib/generation-memory";

const caseId = "case-1";
const memoryKey = `analysis:${caseId}:synthesis`;
const source = {
  n: 1,
  label: "lettre-licenciement.txt",
  documentId: "fca2e4",
  type: "document" as const,
  snippet: "Lettre",
  score: 1,
};

let callbacks: StreamChatCallbacks;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearGenerationMemory();
  streamChatMock.mockReset();
  listCaseGenerationsMock.mockReset();
  listCaseGenerationsMock.mockResolvedValue({ data: [] });
  putCaseGenerationMock.mockReset();
  putCaseGenerationMock.mockResolvedValue({});
  streamChatMock.mockImplementation((_req: unknown, cb: StreamChatCallbacks) => {
    callbacks = cb;
    return { abort: vi.fn(), done: Promise.resolve() };
  });
});

// Démonte les hooks entre deux tests : une analyse laissée « en cours » ne déborde pas sur le test suivant.
afterEach(cleanup);

describe("useCaseAnalysis", () => {
  it("envoie praxia_whole_case et conserve les sources", () => {
    const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    act(() => result.current.generate());
    expect(streamChatMock.mock.calls[0]?.[0]).toMatchObject({
      praxia_case_id: caseId,
      praxia_whole_case: true,
    });
    act(() => callbacks.onSources?.([source]));
    act(() => callbacks.onDelta("Texte"));
    act(() => callbacks.onComplete?.());
    expect(result.current.status).toBe("done");
    expect(result.current.sources).toEqual([source]);
    expect(readGeneration(memoryKey)?.sources).toEqual([source]);
    // Les sources contiennent le texte des pièces : rien dans le stockage du navigateur.
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("lot 4 F-5 : la synthèse reçoit client, rôle et partie adverse", () => {
    const context = analysisContext({
      clientName: "Durand, Marc",
      clientRole: "demandeur",
      opposingParty: "Ateliers Rhône-Mécanique SAS",
      court: null,
    });
    const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis", context));
    act(() => result.current.generate());
    const content = (streamChatMock.mock.calls[0]?.[0] as { messages: Array<{ content: string }> }).messages[0]!.content;
    expect(content).toContain("Le client du cabinet est Durand, Marc (partie demanderesse) ; la partie adverse est Ateliers Rhône-Mécanique SAS.");
    expect(content).toContain("Partie demanderesse (elle a saisi la juridiction) : Durand, Marc.");
    expect(content).toContain("Rédige une synthèse du dossier");
  });

  it("l'analyse terminée survit au remontage (mémoire)", () => {
    const first = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    act(() => first.result.current.generate());
    act(() => callbacks.onDelta("Texte"));
    act(() => callbacks.onComplete?.());
    first.unmount();
    const second = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    expect(second.result.current.content).toBe("Texte");
    expect(second.result.current.status).toBe("done");
  });

  it("flux interrompu : rien n'est mis en cache, statut error", () => {
    const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    act(() => result.current.generate());
    act(() => callbacks.onDelta("Partiel"));
    act(() => callbacks.onError?.(new Error("aborted")));
    expect(readGeneration(memoryKey)).toBeNull();
    expect(result.current.status).toBe("error");
  });

  it("le compteur tourne avant le premier delta puis s'arrête", () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
      act(() => result.current.generate());
      act(() => {
        vi.advanceTimersByTime(12_000);
      });
      expect(result.current.elapsedSeconds).toBe(12);
      act(() => callbacks.onDelta("Le "));
      expect(result.current.elapsedSeconds).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lot 4 F-6 : enregistre la synthèse dans la base chiffrée (sources réduites à des références)", () => {
    const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    act(() => result.current.generate());
    act(() => callbacks.onSources?.([{ ...source, snippet: "y".repeat(800) }]));
    act(() => callbacks.onDelta("Synthèse"));
    act(() => callbacks.onComplete?.());
    expect(putCaseGenerationMock).toHaveBeenCalledTimes(1);
    const [id, kind, body] = putCaseGenerationMock.mock.calls[0] as [string, string, { content: string; sources: Array<Record<string, unknown>> }];
    expect(id).toBe(caseId);
    expect(kind).toBe("synthesis");
    expect(body.content).toBe("Synthèse");
    expect(body.sources[0]?.snippet).toHaveLength(300);
    expect(body.sources[0]).not.toHaveProperty("score");
  });

  it("lot 4 F-6 : après redémarrage (mémoire vide), la synthèse revient de l'API au montage", async () => {
    listCaseGenerationsMock.mockResolvedValue({
      data: [
        {
          kind: "synthesis",
          content: "Synthèse enregistrée",
          sources: [{ n: 1, type: "document", label: "lettre.txt", documentId: "d1", snippet: "Lettre" }],
          generated_at: "2026-11-13T10:00:00.000Z",
          updated_at: "2026-11-13T10:00:00.000Z",
        },
      ],
    });
    const first = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    await waitFor(() => expect(first.result.current.content).toBe("Synthèse enregistrée"));
    first.unmount();
    clearGenerationMemory(); // redémarrage de l'app : plus rien en mémoire
    const second = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    await waitFor(() => expect(second.result.current.status).toBe("done"));
    expect(second.result.current.content).toBe("Synthèse enregistrée");
    expect(second.result.current.sources[0]?.label).toBe("lettre.txt");
    expect(second.result.current.generatedAt).toBe(Date.parse("2026-11-13T10:00:00.000Z"));
    expect(listCaseGenerationsMock).toHaveBeenCalledWith(caseId);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("fix 2 : échec d'enregistrement visible, « Réessayer » réenregistre", async () => {
    putCaseGenerationMock.mockRejectedValueOnce(new Error("500"));
    const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
    act(() => result.current.generate());
    act(() => callbacks.onDelta("Synthèse"));
    act(() => callbacks.onComplete?.());
    await waitFor(() => expect(result.current.saveFailed).toBe(true));
    expect(result.current.content).toBe("Synthèse");
    act(() => result.current.retrySave());
    await waitFor(() => expect(result.current.saveFailed).toBe(false));
    expect(putCaseGenerationMock).toHaveBeenCalledTimes(2);
    expect((putCaseGenerationMock.mock.calls[1] as [string, string, { content: string }])[2].content).toBe("Synthèse");
  });

  describe("lot 2 n° 19 : arrêter, texte coupé, point de vue", () => {
    it("« Arrêter » coupe le flux, n'enregistre rien et revient à l'état initial", () => {
      const abortSpy = vi.fn();
      streamChatMock.mockImplementation((_req: unknown, cb: StreamChatCallbacks) => {
        callbacks = cb;
        return { abort: abortSpy, done: Promise.resolve() };
      });
      const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
      act(() => result.current.generate());
      act(() => callbacks.onDelta("Partiel"));
      act(() => result.current.abort());
      expect(abortSpy).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe("idle");
      expect(result.current.content).toBe("");
      // Un rappel tardif de la génération arrêtée est ignoré.
      act(() => callbacks.onComplete?.());
      expect(result.current.status).toBe("idle");
      expect(readGeneration(memoryKey)).toBeNull();
      expect(putCaseGenerationMock).not.toHaveBeenCalled();
    });

    it("« Arrêter » une régénération : la dernière analyse terminée revient", () => {
      const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
      act(() => result.current.generate());
      act(() => callbacks.onDelta("Première synthèse"));
      act(() => callbacks.onComplete?.());
      act(() => result.current.generate());
      act(() => callbacks.onDelta("Nouvelle"));
      act(() => result.current.abort());
      expect(result.current.status).toBe("done");
      expect(result.current.content).toBe("Première synthèse");
    });

    it("le démontage coupe une génération en cours", () => {
      const abortSpy = vi.fn();
      streamChatMock.mockImplementation((_req: unknown, cb: StreamChatCallbacks) => {
        callbacks = cb;
        return { abort: abortSpy, done: Promise.resolve() };
      });
      const { result, unmount } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
      act(() => result.current.generate());
      unmount();
      expect(abortSpy).toHaveBeenCalled();
    });

    it("texte coupé (limite de longueur) : affiché, signalé, jamais enregistré", () => {
      const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
      act(() => result.current.generate());
      act(() => callbacks.onDelta("Synthèse coupée en pleine"));
      act(() => callbacks.onComplete?.({ truncated: true }));
      expect(result.current.status).toBe("done");
      expect(result.current.truncated).toBe(true);
      expect(result.current.content).toBe("Synthèse coupée en pleine");
      expect(readGeneration(memoryKey)).toBeNull();
      expect(putCaseGenerationMock).not.toHaveBeenCalled();
      act(() => result.current.generate());
      expect(result.current.truncated).toBe(false);
    });

    it("texte coupé après une analyse terminée : la date de l'ancienne analyse n'est plus affichée", () => {
      const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
      act(() => result.current.generate());
      act(() => callbacks.onDelta("Première synthèse complète."));
      act(() => callbacks.onComplete?.({ truncated: false }));
      expect(result.current.generatedAt).not.toBeNull();
      act(() => result.current.generate());
      act(() => callbacks.onDelta("Synthèse coupée en pleine"));
      act(() => callbacks.onComplete?.({ truncated: true }));
      expect(result.current.truncated).toBe(true);
      expect(result.current.generatedAt).toBeNull();
    });

    it("une rédaction en cours est signalée (« Ouvrir l'article » demandera confirmation), plus après la fin", () => {
      const { result } = renderHook(() => useCaseAnalysis(caseId, "synthesis"));
      expect(isGenerationRunning()).toBe(false);
      act(() => result.current.generate());
      expect(isGenerationRunning()).toBe(true);
      act(() => callbacks.onDelta("Synthèse."));
      act(() => callbacks.onComplete?.({ truncated: false }));
      expect(isGenerationRunning()).toBe(false);
    });

    it("forces et faiblesses : demandées du point de vue de la partie représentée", () => {
      const { result } = renderHook(() => useCaseAnalysis(caseId, "strengths"));
      act(() => result.current.generate());
      const content = (streamChatMock.mock.calls[0]?.[0] as { messages: Array<{ content: string }> }).messages[0]!.content;
      expect(content).toContain("du point de vue de la partie représentée");
    });
  });
});
