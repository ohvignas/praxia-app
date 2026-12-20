import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useDeadlineReminders, resetRemindersMemoryForTests } from "../useDeadlineReminders";
import * as caseDeadlines from "@/lib/api/caseDeadlines";
import type { AgendaDeadline } from "@/lib/api/caseDeadlines";

const tomorrow: AgendaDeadline = {
  id: "d1", cabinet_id: "cab", case_id: "c1", label: "Audience de jugement",
  due_date: "2026-11-15", created_at: "2026-01-01T00:00:00Z", kind: "audience",
  source_document_id: null, source_excerpt: null, done_at: null,
  case_reference: "AFF-2026-0003", client_name: "Client fictif",
};

type G = { praxia?: { notifyNative?: unknown } };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 14, 9, 0));
  localStorage.clear();
  resetRemindersMemoryForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (globalThis as G).praxia;
});

describe("useDeadlineReminders", () => {
  it("hors app (notifyNative absent) : aucun appel réseau", () => {
    const spy = vi.spyOn(caseDeadlines, "listAgenda").mockResolvedValue({ data: [tomorrow] });
    renderHook(() => useDeadlineReminders());
    expect(spy).not.toHaveBeenCalled();
  });

  it("envoie le rappel J-1 une seule fois, même après remontage", async () => {
    const notify = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as G).praxia = { notifyNative: notify };
    vi.spyOn(caseDeadlines, "listAgenda").mockResolvedValue({ data: [tomorrow] });

    const first = renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(notify).toHaveBeenCalledWith({
      title: "Demain : Audience de jugement (AFF-2026-0003)",
      body: "dimanche 15 novembre 2026 · Audience",
    });
    first.unmount();

    renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(caseDeadlines.listAgenda).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("lit aussi les échéances passées (30 jours) et rappelle celles en retard", async () => {
    const notify = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as G).praxia = { notifyNative: notify };
    const late: AgendaDeadline = { ...tomorrow, id: "late", due_date: "2026-11-10" };
    const spy = vi.spyOn(caseDeadlines, "listAgenda").mockResolvedValue({ data: [late] });
    renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(spy).toHaveBeenCalledWith("2026-10-15", "2026-11-21");
    expect(notify).toHaveBeenCalledWith({
      title: "En retard : Audience de jugement (AFF-2026-0003)",
      body: "Échéance du mardi 10 novembre 2026 · Audience",
    });
  });

  it("retards groupés : une notification au premier lancement, aucune au remontage", async () => {
    const notify = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as G).praxia = { notifyNative: notify };
    const late = ["2026-11-13", "2026-11-12", "2026-11-11"].map((due_date, i) => ({ ...tomorrow, id: `g${i}`, due_date }));
    vi.spyOn(caseDeadlines, "listAgenda").mockResolvedValue({ data: late });
    const first = renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(notify).toHaveBeenCalledWith({ title: "3 échéances en retard", body: "Ouvrez l'agenda de Praxia pour les voir." });
    first.unmount();
    renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(caseDeadlines.listAgenda).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("échec du GET : silencieux, aucune notification", async () => {
    const notify = vi.fn();
    (globalThis as G).praxia = { notifyNative: notify };
    const spy = vi.spyOn(caseDeadlines, "listAgenda").mockRejectedValue(new Error("hors ligne"));
    renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(notify).not.toHaveBeenCalled();
  });

  it("rejet IPC de notifyNative : silencieux", async () => {
    const notify = vi.fn().mockRejectedValue(new Error("ipc"));
    (globalThis as G).praxia = { notifyNative: notify };
    vi.spyOn(caseDeadlines, "listAgenda").mockResolvedValue({ data: [tomorrow] });
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("persistance : clé déjà stockée, module rechargé → aucun envoi", async () => {
    localStorage.setItem("praxia:reminders:sent", JSON.stringify({ "d1:1": "2026-11-13" }));
    vi.resetModules();
    const notify = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as G).praxia = { notifyNative: notify };
    const api = await import("@/lib/api/caseDeadlines");
    const spy = vi.spyOn(api, "listAgenda").mockResolvedValue({ data: [tomorrow] });
    const rtl = await import("@testing-library/react");
    const mod = await import("../useDeadlineReminders");
    rtl.renderHook(() => mod.useDeadlineReminders());
    await rtl.waitFor(() => expect(spy).toHaveBeenCalled());
    await rtl.act(async () => {});
    expect(notify).not.toHaveBeenCalled();
  });

  it.each(["null", "[]", "42", "{pas du json"])("stockage corrompu %s : repart d'un objet vide et envoie", async (raw) => {
    localStorage.setItem("praxia:reminders:sent", raw);
    const notify = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as G).praxia = { notifyNative: notify };
    vi.spyOn(caseDeadlines, "listAgenda").mockResolvedValue({ data: [tomorrow] });
    renderHook(() => useDeadlineReminders());
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(JSON.parse(localStorage.getItem("praxia:reminders:sent")!)).toEqual({ "d1:1": "2026-11-14" });
  });

  it("purge les entrées de plus de 30 jours, garde les récentes", async () => {
    localStorage.setItem(
      "praxia:reminders:sent",
      JSON.stringify({ "vieux:1": "2026-10-01", "recent:1": "2026-11-01" }),
    );
    const notify = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as G).praxia = { notifyNative: notify };
    vi.spyOn(caseDeadlines, "listAgenda").mockResolvedValue({ data: [] });
    renderHook(() => useDeadlineReminders());
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem("praxia:reminders:sent")!)).toEqual({ "recent:1": "2026-11-01" }),
    );
  });
});
