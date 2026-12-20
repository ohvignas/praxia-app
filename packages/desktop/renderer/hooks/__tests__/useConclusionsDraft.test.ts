import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor, cleanup } from "@testing-library/react";
import { isGenerationRunning } from "@/lib/generation-activity";
import type { StreamChatCallbacks, StreamChatHandle } from "@/lib/api/chat";

vi.mock("@/lib/api/chat", () => ({ streamChat: vi.fn() }));
vi.mock("@/lib/api/caseGenerations", () => ({
  listCaseGenerations: vi.fn(),
  putCaseGeneration: vi.fn(),
}));

import { streamChat } from "@/lib/api/chat";
import { listCaseGenerations, putCaseGeneration } from "@/lib/api/caseGenerations";
import { buildConclusionsPrompt, readConclusionsDraft, useConclusionsDraft } from "../useConclusionsDraft";
import { clearGenerationMemory } from "@/lib/generation-memory";

const BASE = {
  clientName: "Durand, Marc",
  clientRole: "demandeur" as const,
  opposingParty: "Ateliers Rhône-Mécanique SAS",
  court: "Conseil de prud'hommes de Lyon",
};

describe("buildConclusionsPrompt", () => {
  it("le prompt de conclusions mentionne la partie représentée et la juridiction saisie", () => {
    const p = buildConclusionsPrompt(BASE);
    expect(p).toContain("Pour Durand, Marc, partie demanderesse");
    expect(p).toContain("demandes adressées à la juridiction : Conseil de prud'hommes de Lyon");
    expect(p).not.toContain("(Pièce n°4)");
    expect(p).toContain("[n]");
  });

  it("interdit toute demande au profit de la partie adverse", () => {
    expect(buildConclusionsPrompt(BASE)).toContain(
      "Ne formule jamais de demande au profit de Ateliers Rhône-Mécanique SAS.",
    );
  });

  it("lot 4 F-3 : consigne de camp explicite (client, rôle, adverse)", () => {
    expect(buildConclusionsPrompt(BASE)).toContain(
      "Vous rédigez pour Durand, Marc (partie demanderesse) contre Ateliers Rhône-Mécanique SAS. " +
        "Chaque moyen de la DISCUSSION et chaque demande du dispositif doit servir Durand, Marc. " +
        "Ne jamais demander au juge de retenir la thèse de Ateliers Rhône-Mécanique SAS.",
    );
    expect(buildConclusionsPrompt(BASE)).toContain(
      "Partie demanderesse (elle a saisi la juridiction) : Durand, Marc. Partie défenderesse : Ateliers Rhône-Mécanique SAS.",
    );
  });

  it("sans adverse ni juridiction : formules génériques", () => {
    const p = buildConclusionsPrompt({ ...BASE, clientRole: "defendeur", opposingParty: null, court: null });
    expect(p).toContain("partie défenderesse");
    expect(p).toContain("au profit de la partie adverse.");
    expect(p).toContain("demandes adressées à la juridiction : juridiction saisie");
  });
});

describe("useConclusionsDraft : conservation du brouillon", () => {
  let cb: StreamChatCallbacks;
  // Démonte les hooks entre deux tests : un brouillon laissé « en cours » ne déborde pas sur le test suivant.
  afterEach(cleanup);
  beforeEach(() => {
    sessionStorage.clear();
    clearGenerationMemory();
    vi.mocked(listCaseGenerations).mockReset().mockResolvedValue({ data: [] });
    vi.mocked(putCaseGeneration).mockReset().mockResolvedValue({} as never);
    vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
      cb = c;
      return { abort: vi.fn(), done: Promise.resolve() };
    });
  });
  const opts = { caseId: "case-1", representation: BASE };
  const SRC = { n: 1, type: "document" as const, label: "Pièce 1", documentId: "d1", snippet: "x", score: 1 };

  it("le brouillon survit au remontage", () => {
    const first = renderHook(() => useConclusionsDraft(opts));
    act(() => first.result.current.generate());
    act(() => {
      cb.onSources?.([SRC]);
      cb.onDelta("**I. FAITS** [1]");
      cb.onComplete?.();
    });
    first.unmount();
    const second = renderHook(() => useConclusionsDraft(opts));
    expect(second.result.current.draft).toBe("**I. FAITS** [1]");
    expect(second.result.current.sources).toEqual([SRC]);
    expect(second.result.current.hasGenerated).toBe(true);
    expect(readConclusionsDraft("case-1")?.content).toBe("**I. FAITS** [1]");
  });

  it("une rédaction en cours est signalée (« Ouvrir l'article » demandera confirmation), plus après la fin", () => {
    const { result } = renderHook(() => useConclusionsDraft(opts));
    expect(isGenerationRunning()).toBe(false);
    act(() => result.current.generate());
    expect(isGenerationRunning()).toBe(true);
    act(() => {
      cb.onDelta("I. FAITS.");
      cb.onComplete?.();
    });
    expect(isGenerationRunning()).toBe(false);
  });

  it("n° 13 : texte coupé (limite de longueur) : affiché mais jamais enregistré comme terminé, signalé", () => {
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => {
      cb.onDelta("I. FAITS. En conséquence, il");
      cb.onComplete?.({ truncated: true });
    });
    expect(result.current.draft).toBe("I. FAITS. En conséquence, il");
    expect(result.current.truncated).toBe(true);
    expect(result.current.isStreaming).toBe(false);
    expect(readConclusionsDraft("case-1")).toBeNull();
    expect(putCaseGeneration).not.toHaveBeenCalled();
    // Relancer efface le signalement.
    act(() => result.current.generate());
    expect(result.current.truncated).toBe(false);
  });

  it("brouillon interrompu : non mis en cache", () => {
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => {
      cb.onDelta("début");
      cb.onError?.(new Error("coupé"));
    });
    expect(readConclusionsDraft("case-1")).toBeNull();
  });

  it("régénération interrompue : le brouillon en cache est conservé", () => {
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => {
      cb.onDelta("ancien");
      cb.onComplete?.();
    });
    act(() => result.current.generate());
    act(() => {
      cb.onDelta("nouveau partiel");
      cb.onError?.(new Error("coupé"));
    });
    expect(readConclusionsDraft("case-1")?.content).toBe("ancien");
    expect(result.current.draft).toBe("ancien");
    expect(result.current.error).not.toBeNull();
  });

  it("régénération : l'ancien brouillon et ses sources restent affichés jusqu'au premier morceau du nouveau", () => {
    const SRC2 = { ...SRC, n: 2, documentId: "d2" };
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => {
      cb.onSources?.([SRC]);
      cb.onDelta("ancien");
      cb.onComplete?.();
    });
    act(() => result.current.generate());
    expect(result.current.draft).toBe("ancien");
    expect(result.current.sources).toEqual([SRC]);
    expect(result.current.awaitingFirstText).toBe(true);
    act(() => cb.onSources?.([SRC2]));
    expect(result.current.draft).toBe("ancien");
    expect(result.current.sources).toEqual([SRC]);
    expect(result.current.newSourcesRead).toBe(true);
    act(() => cb.onDelta("nouveau"));
    expect(result.current.draft).toBe("nouveau");
    expect(result.current.sources).toEqual([SRC2]);
    expect(result.current.awaitingFirstText).toBe(false);
  });

  it("le brouillon n'est jamais écrit dans sessionStorage ni localStorage", () => {
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => {
      cb.onSources?.([SRC]);
      cb.onDelta("texte");
      cb.onComplete?.();
    });
    expect(readConclusionsDraft("case-1")?.content).toBe("texte");
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it("lot 4 F-6 : brouillon terminé enregistré dans la base chiffrée", () => {
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => {
      cb.onSources?.([SRC]);
      cb.onDelta("PAR CES MOTIFS");
      cb.onComplete?.();
    });
    expect(vi.mocked(putCaseGeneration)).toHaveBeenCalledWith(
      "case-1",
      "conclusions",
      expect.objectContaining({
        content: "PAR CES MOTIFS",
        sources: [{ n: 1, type: "document", label: "Pièce 1", documentId: "d1", snippet: "x" }],
      }),
    );
  });

  it("lot 4 F-6 : après redémarrage (mémoire vide), le brouillon revient de l'API au remontage", async () => {
    vi.mocked(listCaseGenerations).mockResolvedValue({
      data: [
        {
          kind: "conclusions",
          content: "**I. FAITS** enregistré",
          sources: [{ n: 1, type: "document", label: "Pièce 1", documentId: "d1", snippet: "x" }],
          generated_at: "2026-11-13T10:00:00.000Z",
          updated_at: "2026-11-13T10:00:00.000Z",
        },
      ],
    });
    const { result } = renderHook(() => useConclusionsDraft(opts));
    await waitFor(() => expect(result.current.draft).toBe("**I. FAITS** enregistré"));
    expect(result.current.hasGenerated).toBe(true);
    expect(result.current.sources[0]?.documentId).toBe("d1");
    expect(readConclusionsDraft("case-1")?.content).toBe("**I. FAITS** enregistré");
  });

  it("lot 4 F-6 : une génération lancée avant la fin du chargement n'est pas écrasée", async () => {
    let resolveList: (v: { data: never[] }) => void = () => {};
    vi.mocked(listCaseGenerations).mockReturnValue(new Promise((r) => (resolveList = r)) as never);
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => cb.onDelta("nouveau"));
    await act(async () => {
      resolveList({ data: [] });
      await Promise.resolve();
    });
    expect(result.current.draft).toBe("nouveau");
  });

  it("fix 2 : échec d'enregistrement du brouillon visible, « Réessayer » réenregistre", async () => {
    vi.mocked(putCaseGeneration).mockRejectedValueOnce(new Error("hors ligne"));
    const { result } = renderHook(() => useConclusionsDraft(opts));
    act(() => result.current.generate());
    act(() => {
      cb.onDelta("PAR CES MOTIFS");
      cb.onComplete?.();
    });
    await waitFor(() => expect(result.current.saveFailed).toBe(true));
    act(() => result.current.retrySave());
    await waitFor(() => expect(result.current.saveFailed).toBe(false));
    expect(vi.mocked(putCaseGeneration)).toHaveBeenCalledTimes(2);
  });
});
