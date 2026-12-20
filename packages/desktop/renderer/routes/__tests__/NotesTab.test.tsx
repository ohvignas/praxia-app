import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NotesTab } from "../case-detail/NotesTab";

type Note = {
  id: string;
  case_id: string;
  title: string;
  body: string;
  met_at: string | null;
  created_at: string;
  updated_at: string;
};

const mk = (over: Partial<Note> & { id: string; title: string }): Note => ({
  case_id: "case-1",
  body: "",
  met_at: null,
  created_at: "2026-11-01T10:00:00.000Z",
  updated_at: "2026-11-01T10:00:00.000Z",
  ...over,
});

let notes: Note[];
let failPatch = false;
const calls: Array<{ method: string; path: string; body: unknown }> = [];

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    apiFetch: vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ method, path, body });
      if (method === "GET") return Promise.resolve({ data: notes });
      if (method === "POST") {
        const n = mk({ id: `n${notes.length + 1}`, title: String(body?.title), body: String(body?.body ?? ""), met_at: (body?.met_at as string | null) ?? null });
        notes = [n, ...notes];
        return Promise.resolve(n);
      }
      const id = path.split("/").pop()!;
      if (method === "PATCH") {
        if (failPatch) return Promise.reject(new actual.ApiError(500, "boom"));
        notes = notes.map((n) => (n.id === id ? { ...n, ...(body as Partial<Note>) } : n));
        return Promise.resolve(notes.find((n) => n.id === id));
      }
      notes = notes.filter((n) => n.id !== id);
      return Promise.resolve({ deleted: true });
    }),
  };
});

function renderTab() {
  return render(
    <MemoryRouter initialEntries={["/cases/case-1/notes"]}>
      <Routes>
        <Route path="/cases/:id/notes" element={<NotesTab />} />
      </Routes>
    </MemoryRouter>,
  );
}

const patches = () => calls.filter((c) => c.method === "PATCH");

describe("NotesTab", () => {
  beforeEach(() => {
    notes = [];
    failPatch = false;
    calls.length = 0;
    vi.useRealTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("état vide : message et bouton « Nouvelle note d'entretien »", async () => {
    renderTab();
    expect(await screen.findByText("Aucune note. Consignez ici ce que dit votre client pendant un rendez-vous.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nouvelle note d'entretien" })).toBeTruthy();
    expect(screen.queryByLabelText("Titre")).toBeNull();
  });

  it("liste à gauche : titre + date ; sélection d'une note → éditeur « Titre », « Date de l'entretien », texte", async () => {
    notes = [
      mk({ id: "a", title: "RDV du 3 novembre", body: "Le client dit…", met_at: "2026-11-03" }),
      mk({ id: "b", title: "Appel rapide" }),
    ];
    renderTab();
    const list = await screen.findByRole("list", { name: "Notes d'entretien" });
    expect(within(list).getByText("RDV du 3 novembre")).toBeTruthy();
    expect(within(list).getByText("3 novembre 2026")).toBeTruthy();
    expect(within(list).getByText("Appel rapide")).toBeTruthy();

    // La première note est ouverte par défaut.
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("RDV du 3 novembre");
    expect((screen.getByLabelText("Date de l'entretien") as HTMLInputElement).value).toBe("2026-11-03");
    expect((screen.getByLabelText("Notes de l'entretien") as HTMLTextAreaElement).value).toBe("Le client dit…");

    fireEvent.click(within(list).getByRole("button", { name: /Appel rapide/ }));
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Appel rapide");
  });

  it("« Nouvelle note d'entretien » crée « Entretien du <date longue> », date du jour locale, focus sur le corps", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 14, 23, 30));
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Nouvelle note d'entretien" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ title: "Entretien du 14 novembre 2026", body: "", met_at: "2026-11-14" });
    await waitFor(() => expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Entretien du 14 novembre 2026"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Notes de l'entretien")));
  });

  it("blur : PATCH seulement si la valeur a changé, puis « Enregistré » (role=status)", async () => {
    notes = [mk({ id: "a", title: "RDV", body: "avant" })];
    renderTab();
    const body = (await screen.findByLabelText("Notes de l'entretien")) as HTMLTextAreaElement;
    fireEvent.blur(body);
    expect(patches()).toHaveLength(0);

    fireEvent.change(body, { target: { value: "après" } });
    fireEvent.blur(body);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toMatchObject({ path: "/v1/cases/case-1/notes/a", body: { body: "après" } });
    const status = await screen.findByRole("status");
    expect(status.textContent).toBe("Enregistré");
  });

  it("date : PATCH met_at ; vider la date envoie null", async () => {
    notes = [mk({ id: "a", title: "RDV", met_at: "2026-11-03" })];
    renderTab();
    const date = (await screen.findByLabelText("Date de l'entretien")) as HTMLInputElement;
    fireEvent.change(date, { target: { value: "2026-11-05" } });
    fireEvent.blur(date);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]?.body).toEqual({ met_at: "2026-11-05" });
    fireEvent.change(date, { target: { value: "" } });
    fireEvent.blur(date);
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]?.body).toEqual({ met_at: null });
  });

  it("échec d'enregistrement : « La note n'a pas été enregistrée. Réessayez. » et le texte reste dans l'éditeur", async () => {
    notes = [mk({ id: "a", title: "RDV", body: "avant" })];
    failPatch = true;
    renderTab();
    const body = (await screen.findByLabelText("Notes de l'entretien")) as HTMLTextAreaElement;
    fireEvent.change(body, { target: { value: "texte précieux" } });
    fireEvent.blur(body);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("La note n'a pas été enregistrée. Réessayez.");
    expect((screen.getByLabelText("Notes de l'entretien") as HTMLTextAreaElement).value).toBe("texte précieux");
    expect(screen.queryByText("Enregistré")).toBeNull();
  });

  it("titre vide : pas d'enregistrement, ancien titre gardé, message de champ", async () => {
    notes = [mk({ id: "a", title: "RDV" })];
    renderTab();
    const title = (await screen.findByLabelText("Titre")) as HTMLInputElement;
    fireEvent.change(title, { target: { value: "   " } });
    fireEvent.blur(title);
    expect(await screen.findByText("Donnez un titre à la note.")).toBeTruthy();
    expect(patches()).toHaveLength(0);
    expect(title.value).toBe("RDV");
    expect(title.getAttribute("aria-invalid")).toBe("true");
  });

  it("suppression : confirmation « Supprimer cette note ? », annulation sans effet, puis suppression", async () => {
    notes = [mk({ id: "a", title: "RDV" }), mk({ id: "b", title: "Appel" })];
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Supprimer la note" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Supprimer cette note ?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Supprimer la note" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.path === "/v1/cases/case-1/notes/a")).toBe(true));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Notes d'entretien" })).queryByText("RDV")).toBeNull());
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Appel");
  });

  describe("enregistrement pendant la frappe et à la fermeture", () => {
    it("frappe puis 1,5 s sans blur → PATCH envoyé avec le texte (pas avant)", async () => {
      notes = [mk({ id: "a", title: "RDV", body: "avant" })];
      renderTab();
      const body = (await screen.findByLabelText("Notes de l'entretien")) as HTMLTextAreaElement;
      vi.useFakeTimers();
      fireEvent.change(body, { target: { value: "en cours de frappe" } });
      await act(async () => {
        vi.advanceTimersByTime(1400);
      });
      expect(patches()).toHaveLength(0);
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      expect(patches()).toHaveLength(1);
      expect(patches()[0]?.body).toEqual({ body: "en cours de frappe" });
      // Le blur qui suit n'envoie pas de doublon.
      fireEvent.blur(body);
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
      expect(patches()).toHaveLength(1);
    });

    it("chaque frappe repousse l'échéance ; titre enregistré aussi", async () => {
      notes = [mk({ id: "a", title: "RDV", body: "" })];
      renderTab();
      const title = (await screen.findByLabelText("Titre")) as HTMLInputElement;
      vi.useFakeTimers();
      fireEvent.change(title, { target: { value: "RDV 1" } });
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      fireEvent.change(title, { target: { value: "RDV 12" } });
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(patches()).toHaveLength(0);
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
      expect(patches().map((p) => p.body)).toEqual([{ title: "RDV 12" }]);
    });

    it("démontage avec brouillon non enregistré → PATCH envoyé", async () => {
      notes = [mk({ id: "a", title: "RDV", body: "avant" })];
      const { unmount } = renderTab();
      const body = (await screen.findByLabelText("Notes de l'entretien")) as HTMLTextAreaElement;
      fireEvent.change(body, { target: { value: "perdu sans correctif" } });
      expect(patches()).toHaveLength(0);
      unmount();
      await waitFor(() => expect(patches()).toHaveLength(1));
      expect(patches()[0]).toMatchObject({ path: "/v1/cases/case-1/notes/a", body: { body: "perdu sans correctif" } });
    });

    it("pagehide et visibilitychange (hidden) enregistrent le brouillon", async () => {
      notes = [mk({ id: "a", title: "RDV", body: "avant" })];
      renderTab();
      const body = (await screen.findByLabelText("Notes de l'entretien")) as HTMLTextAreaElement;
      fireEvent.change(body, { target: { value: "texte" } });
      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });
      await waitFor(() => expect(patches()).toHaveLength(1));
      fireEvent.change(body, { target: { value: "texte 2" } });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await waitFor(() => expect(patches()).toHaveLength(2));
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    });

    it("rien n'a changé : aucun PATCH (frappe annulée, démontage)", async () => {
      notes = [mk({ id: "a", title: "RDV", body: "avant" })];
      const { unmount } = renderTab();
      const body = (await screen.findByLabelText("Notes de l'entretien")) as HTMLTextAreaElement;
      vi.useFakeTimers();
      fireEvent.change(body, { target: { value: "autre" } });
      fireEvent.change(body, { target: { value: "avant" } });
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      unmount();
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect(patches()).toHaveLength(0);
    });
  });
});
