import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useStopwatch } from "../useStopwatch";
import * as caseFees from "@/lib/api/caseFees";

const KEY = "praxia:stopwatch:case-1";
const NOW = new Date(2026, 10, 14, 10, 0, 0).getTime();
const HOUR = 3_600_000;

describe("useStopwatch", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("à l'arrêt par défaut : running faux, elapsedMs 0", () => {
    const { result } = renderHook(() => useStopwatch("case-1"));
    expect(result.current.running).toBe(false);
    expect(result.current.elapsedMs).toBe(0);
  });

  it("start : démarre, mémorise le début dans localStorage praxia:stopwatch:<caseId>, et le temps avance", () => {
    const { result } = renderHook(() => useStopwatch("case-1"));
    act(() => result.current.start());
    expect(result.current.running).toBe(true);
    expect(localStorage.getItem(KEY)).toBe(String(NOW));
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(result.current.elapsedMs).toBe(65_000);
  });

  it("démontage puis remontage : toujours en cours, temps continu (Review Focus 5)", () => {
    const first = renderHook(() => useStopwatch("case-1"));
    act(() => first.result.current.start());
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    first.unmount();
    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    const second = renderHook(() => useStopwatch("case-1"));
    expect(second.result.current.running).toBe(true);
    expect(second.result.current.elapsedMs).toBe(15 * 60_000);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(second.result.current.elapsedMs).toBe(16 * 60_000);
  });

  it("un chronomètre par affaire : une autre affaire n'est pas affectée", () => {
    const a = renderHook(() => useStopwatch("case-1"));
    act(() => a.result.current.start());
    const b = renderHook(() => useStopwatch("case-2"));
    expect(b.result.current.running).toBe(false);
    expect(localStorage.getItem("praxia:stopwatch:case-2")).toBeNull();
  });

  it("start pendant qu'il tourne : le début d'origine est conservé", () => {
    const { result } = renderHook(() => useStopwatch("case-1"));
    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    act(() => result.current.start());
    expect(localStorage.getItem(KEY)).toBe(String(NOW));
    expect(result.current.elapsedMs).toBe(60_000);
  });

  it("stop : minutes = max(1, arrondi), arrête et efface le début, aucun envoi au serveur", () => {
    const create = vi.spyOn(caseFees, "createTimeEntry");
    const { result } = renderHook(() => useStopwatch("case-1"));
    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    let out!: { minutes: number; needsConfirm: boolean };
    act(() => {
      out = result.current.stop();
    });
    expect(out).toEqual({ minutes: 1, needsConfirm: false });
    expect(result.current.running).toBe(false);
    expect(result.current.elapsedMs).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("stop : 89 min 40 s → 90 minutes (arrondi à la minute la plus proche)", () => {
    const { result } = renderHook(() => useStopwatch("case-1"));
    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(89 * 60_000 + 40_000);
    });
    let out!: { minutes: number; needsConfirm: boolean };
    act(() => {
      out = result.current.stop();
    });
    expect(out.minutes).toBe(90);
  });

  it("stop après 13 h → needsConfirm vrai, rien n'est enregistré ; exactement 12 h → pas de confirmation", () => {
    const create = vi.spyOn(caseFees, "createTimeEntry");
    const { result } = renderHook(() => useStopwatch("case-1"));
    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(13 * HOUR);
    });
    let out!: { minutes: number; needsConfirm: boolean };
    act(() => {
      out = result.current.stop();
    });
    expect(out).toEqual({ minutes: 780, needsConfirm: true });
    expect(create).not.toHaveBeenCalled();

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(12 * HOUR);
    });
    act(() => {
      out = result.current.stop();
    });
    expect(out).toEqual({ minutes: 720, needsConfirm: false });
  });

  it("stop sans chronomètre en cours : 1 minute minimum sans confirmation, sans effet de bord", () => {
    const { result } = renderHook(() => useStopwatch("case-1"));
    let out!: { minutes: number; needsConfirm: boolean };
    act(() => {
      out = result.current.stop();
    });
    expect(out).toEqual({ minutes: 1, needsConfirm: false });
    expect(result.current.running).toBe(false);
  });

  it("reset : arrête et oublie le début sans rien rendre", () => {
    const { result } = renderHook(() => useStopwatch("case-1"));
    act(() => result.current.start());
    act(() => result.current.reset());
    expect(result.current.running).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("valeur stockée illisible : ignorée (pas en cours) et nettoyée", () => {
    localStorage.setItem(KEY, "n'importe quoi");
    const { result } = renderHook(() => useStopwatch("case-1"));
    expect(result.current.running).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("début dans le futur (horloge reculée) : le temps ne devient jamais négatif", () => {
    localStorage.setItem(KEY, String(NOW + 60_000));
    const { result } = renderHook(() => useStopwatch("case-1"));
    expect(result.current.elapsedMs).toBe(0);
  });

  it("changement d'affaire : relit le chronomètre de la nouvelle affaire", () => {
    localStorage.setItem("praxia:stopwatch:case-2", String(NOW - 5 * 60_000));
    const { result, rerender } = renderHook(({ id }) => useStopwatch(id), { initialProps: { id: "case-1" } });
    expect(result.current.running).toBe(false);
    rerender({ id: "case-2" });
    expect(result.current.running).toBe(true);
    expect(result.current.elapsedMs).toBe(5 * 60_000);
  });

  it("stockage inaccessible : fonctionne quand même en mémoire", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = renderHook(() => useStopwatch("case-1"));
    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current.running).toBe(true);
    expect(result.current.elapsedMs).toBe(30_000);
  });
});
