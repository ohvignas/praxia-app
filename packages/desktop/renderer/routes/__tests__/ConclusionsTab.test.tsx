import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { ConclusionsTab } from "../case-detail/ConclusionsTab";
import type { StreamChatCallbacks, StreamChatHandle } from "@/lib/api/chat";

// Mock the chat client (the real LLM transport) so no network is hit.
const putState = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/api/caseGenerations", () => ({
  listCaseGenerations: () => Promise.resolve({ data: [] }),
  putCaseGeneration: () => (putState.fail ? Promise.reject(new Error("500")) : Promise.resolve({})),
}));
const exportMock = vi.hoisted(() => ({ exportCaseDocx: vi.fn(), downloadBlob: vi.fn() }));
vi.mock("@/lib/api/exports", () => ({ exportCaseDocx: exportMock.exportCaseDocx }));
vi.mock("@/lib/download", () => ({ downloadBlob: exportMock.downloadBlob }));
vi.mock("@/lib/api/chat", () => ({
  streamChat: vi.fn(),
}));

import { streamChat } from "@/lib/api/chat";
import * as detail from "@/hooks/useCaseDetail";
import type { CaseDto } from "@/lib/api/cases";

const CASE: CaseDto = {
  id: "case-1",
  reference: "AFF-1",
  client_name: "Durand, Marc",
  matter: "Licenciement",
  sensitivity: "medium",
  jurisdiction_id: null,
  client_role: "demandeur",
  opposing_party: "Ateliers Rhône-Mécanique SAS",
  court: "Conseil de prud'hommes de Lyon",
  created_at: "2026-01-01T00:00:00.000Z",
  pieces_count: 0,
};

function mockCase(data: CaseDto | null) {
  vi.spyOn(detail, "useCaseDetail").mockReturnValue({
    data,
    loading: false,
    error: null,
    notFound: data === null,
  });
}

beforeEach(() => mockCase(CASE));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  cleanup();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cases/:id/conclusions" element={<ConclusionsTab />} />
        <Route path="/conclusions" element={<ConclusionsTab />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ConclusionsTab", () => {
  it("shows the empty state and an enabled generate button when a case id is present", () => {
    renderAt("/cases/case-1/conclusions");
    expect(screen.getByText("Aucun brouillon pour l'instant")).toBeTruthy();
    const btn = screen.getByRole("button", { name: /Générer un brouillon/i });
    expect((btn as HTMLButtonElement).disabled).toBe(false);
  });

  it("rôle inconnu : bouton désactivé et consigne claire", () => {
    mockCase({ ...CASE, client_role: null });
    renderAt("/cases/case-1/conclusions");
    const btn = screen.getByRole("button", { name: /Générer un brouillon/i });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText("Indiquez d'abord la partie que vous représentez (Modifier l'affaire)."),
    ).toBeTruthy();
  });

  it("échec de chargement de l'affaire : explication, bouton désactivé", () => {
    vi.spyOn(detail, "useCaseDetail").mockReturnValue({
      data: null, loading: false, error: new Error("boom"), notFound: false,
    });
    renderAt("/cases/case-1/conclusions");
    expect((screen.getByRole("button", { name: /Générer un brouillon/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("Impossible de charger l'affaire");
  });

  it("disables generation with an honest note when no case id is available", () => {
    renderAt("/conclusions");
    const btn = screen.getByRole("button", { name: /Générer un brouillon/i });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Génération indisponible/i)).toBeTruthy();
  });

  it("triggers a real generation (streamChat) forwarding the case id, and streams the draft", async () => {
    let captured: { req: unknown; cb: StreamChatCallbacks } | null = null;
    vi.mocked(streamChat).mockImplementation((req, cb): StreamChatHandle => {
      captured = { req, cb };
      return { abort: vi.fn(), done: Promise.resolve() };
    });

    renderAt("/cases/case-42/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));

    expect(streamChat).toHaveBeenCalledTimes(1);
    expect((captured!.req as { praxia_case_id?: string }).praxia_case_id).toBe("case-42");
    const sys = (captured!.req as { messages: Array<{ role: string; content: string }> }).messages[0]!.content;
    expect(sys).toContain("Pour Durand, Marc, partie demanderesse");

    // Server streams the draft back.
    captured!.cb.onDelta("I. RAPPEL DES FAITS");
    captured!.cb.onDelta(" (Pièce n°4)");
    captured!.cb.onComplete?.();

    expect(await screen.findByText(/I\. RAPPEL DES FAITS \(Pièce n°4\)/)).toBeTruthy();
    // Regenerate + Copy actions appear after a generation.
    expect(screen.getByRole("button", { name: /Régénérer/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Copier/i })).toBeTruthy();
  });

  it("Régénérer demande d'abord « Remplacer le brouillon actuel ? » ; Annuler ne relance rien", async () => {
    let cb: StreamChatCallbacks | null = null;
    vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
      cb = c;
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-regen/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    act(() => {
      cb!.onDelta("I. FAITS anciens");
      cb!.onComplete?.();
    });
    await screen.findByText(/I\. FAITS anciens/);

    fireEvent.click(screen.getByRole("button", { name: /Régénérer/i }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Remplacer le brouillon actuel ?");
    expect(streamChat).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(streamChat).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Régénérer/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Remplacer" }));
    await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(2));
    // L'ancien texte reste lisible tant que le nouveau n'a pas commencé.
    expect(screen.getByText(/I\. FAITS anciens/)).toBeTruthy();
  });

  it("lot 5 UX-12 : avant le premier texte, compteur « Lecture des pièces de l'affaire… N s » comme les autres analyses", () => {
    vi.useFakeTimers();
    try {
      let cb: StreamChatCallbacks | null = null;
      vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
        cb = c;
        return { abort: vi.fn(), done: new Promise(() => {}) };
      });
      // Texte visible complet de la ligne d'attente (phase + compteur dans deux balises).
      const waitLine = (re: RegExp) =>
        screen.getByText((_, el) => el?.tagName === "P" && re.test(el.textContent ?? ""));
      renderAt("/cases/case-1/conclusions");
      fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
      expect(waitLine(/Lecture des pièces de l'affaire… 0 s/)).toBeTruthy();
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(waitLine(/Lecture des pièces de l'affaire… 3 s/)).toBeTruthy();
      expect(screen.getByText("Un brouillon complet prend souvent une à deux minutes.")).toBeTruthy();
      // Annonce lecteur d'écran : la phase seulement, pas chaque seconde.
      const status = screen.getByRole("status");
      expect(status.textContent).toBe("Lecture des pièces de l'affaire…");
      expect(screen.getByText("3 s").getAttribute("aria-hidden")).toBe("true");
      act(() => {
        cb!.onDelta("I. RAPPEL DES FAITS");
      });
      expect(screen.queryByText(/Lecture des pièces de l'affaire…/)).toBeNull();
      expect(screen.getByText("Rédaction en cours…")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("UX-18 : le compteur reste visible tant qu'aucun texte n'est arrivé, y compris en phase « Rédaction en cours… »", () => {
    vi.useFakeTimers();
    try {
      let cb: StreamChatCallbacks | null = null;
      vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
        cb = c;
        return { abort: vi.fn(), done: new Promise(() => {}) };
      });
      const waitLine = (re: RegExp) =>
        screen.getByText((_, el) => el?.tagName === "P" && re.test(el.textContent ?? ""));
      renderAt("/cases/case-1/conclusions");
      fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
      // Les pièces sont lues : la rédaction commence, sans texte visible encore.
      act(() => {
        cb!.onSources?.([{ n: 1, type: "document", label: "Pièce 1", documentId: "d1", snippet: "x", score: 1 }]);
        vi.advanceTimersByTime(52_000);
      });
      expect(waitLine(/Rédaction en cours… 52 s/)).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe("Rédaction en cours…");
      expect(screen.getByText("52 s").getAttribute("aria-hidden")).toBe("true");
      // Un premier fragment vide de texte (espaces) ne fait pas disparaître le compteur.
      act(() => {
        cb!.onDelta("\n");
        vi.advanceTimersByTime(1000);
      });
      expect(waitLine(/Rédaction en cours… 53 s/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("UX-18 : « Arrêter » interrompt la génération, rien n'est mis en cache, retour à « Générer un brouillon »", async () => {
    let cb: StreamChatCallbacks | null = null;
    const abortFn = vi.fn();
    vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
      cb = c;
      return { abort: abortFn, done: new Promise(() => {}) };
    });
    renderAt("/cases/case-77/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    act(() => {
      cb!.onDelta("I. RAPPEL DES FAITS partiel");
    });
    fireEvent.click(screen.getByRole("button", { name: "Arrêter" }));
    expect(abortFn).toHaveBeenCalledTimes(1);
    // L'erreur d'arrêt qui suit côté transport ne s'affiche pas comme un échec.
    act(() => {
      cb!.onError?.(new Error("La génération a été arrêtée."));
    });
    expect(screen.getByRole("button", { name: /Générer un brouillon/i })).toBeTruthy();
    expect(screen.queryByText(/RAPPEL DES FAITS partiel/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Arrêter" })).toBeNull();
  });

  it("lot 4 F-3 : brouillon qui plaide la thèse adverse → avertissement visible", async () => {
    let cb: StreamChatCallbacks | null = null;
    vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
      cb = c;
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-43/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    cb!.onDelta("III. PAR CES MOTIFS\n- De déclarer le licenciement de M. Durand pour faute grave.");
    cb!.onComplete?.();
    expect(
      await screen.findByText("Vérifiez le camp : ce brouillon semble reprendre la thèse adverse."),
    ).toBeTruthy();
  });

  it("lot 4 F-3 : brouillon qui sert le client → pas d'avertissement", async () => {
    let cb: StreamChatCallbacks | null = null;
    vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
      cb = c;
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-44/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    cb!.onDelta("III. PAR CES MOTIFS\n- Dire que le licenciement est sans cause réelle et sérieuse.");
    cb!.onComplete?.();
    expect(await screen.findByText(/sans cause réelle/)).toBeTruthy();
    expect(screen.queryByText(/Vérifiez le camp/)).toBeNull();
  });

  it("shows an honest error state when generation fails (no fake fallback content)", async () => {
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      cb.onError?.(new Error("Failed to fetch"));
      return { abort: vi.fn(), done: Promise.resolve() };
    });

    renderAt("/cases/case-7/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));

    await waitFor(() => expect(screen.getByText("Génération impossible")).toBeTruthy());
  });

  it("rend le Markdown sans astérisques", async () => {
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      cb.onDelta("**I. RAPPEL DES FAITS ET DE LA PROCÉDURE**");
      cb.onComplete?.();
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-9/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    const title = await screen.findByText("I. RAPPEL DES FAITS ET DE LA PROCÉDURE");
    expect(title.tagName).toBe("STRONG");
    expect(screen.queryByText(/\*\*/)).toBeNull();
  });

  it("la citation [1] devient une pastille cliquable", async () => {
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      cb.onSources?.([{ n: 1, type: "document", label: "Pièce 1", documentId: "d1", snippet: "x", score: 1 }]);
      cb.onDelta("Le contrat est signé [1].");
      cb.onComplete?.();
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-10/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    expect(await screen.findByRole("button", { name: "Ouvrir la pièce Pièce 1" })).toBeTruthy();
  });

  it("l'erreur n'évoque plus les services locaux", async () => {
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      // streamChat traduit déjà les erreurs du navigateur (cf. chat.test.ts).
      cb.onError?.(new Error("L'assistant n'a pas pu répondre."));
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-11/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("L'assistant n'a pas pu répondre."));
    expect(screen.getByRole("alert").textContent).toContain("Relancez la génération avec le bouton ci-dessus.");
    expect(screen.getByRole("alert").textContent).not.toContain("Réessayer");
    expect(screen.getByRole("alert").textContent).not.toContain("services locaux");
  });

  it("fix 2 : brouillon non enregistré → « Non enregistré. » puis « Réessayer » l'enregistre", async () => {
    putState.fail = true;
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      cb.onDelta("PAR CES MOTIFS");
      cb.onComplete?.();
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-12/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    expect(await screen.findByText("Non enregistré.")).toBeTruthy();
    putState.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Réessayer l'enregistrement" }));
    await waitFor(() => expect(screen.queryByText("Non enregistré.")).toBeNull());
  });

  it("export Word : désactivé pendant la génération, puis télécharge un .docx", async () => {
    let cb: StreamChatCallbacks | null = null;
    vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
      cb = c;
      return { abort: vi.fn(), done: new Promise(() => {}) };
    });
    const blob = new Blob(["PK"]);
    exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "AFF-1-conclusions-2026-11-14.docx" });
    renderAt("/cases/case-50/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    act(() => {
      cb!.onDelta("PAR CES MOTIFS");
    });
    const exportBtn = screen.getByRole("button", { name: /Exporter en Word/i }) as HTMLButtonElement;
    expect(exportBtn.disabled).toBe(true);
    await act(async () => {
      cb!.onComplete?.();
    });
    await waitFor(() => expect((screen.getByRole("button", { name: /Exporter en Word/i }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Exporter en Word/i }));
    await waitFor(() => expect(exportMock.downloadBlob).toHaveBeenCalledTimes(1));
    expect(exportMock.exportCaseDocx).toHaveBeenCalledWith("case-50", { kind: "conclusions" });
    const [sentBlob, name] = exportMock.downloadBlob.mock.calls[0]!;
    expect(sentBlob).toBe(blob);
    expect(String(name)).toMatch(/\.docx$/);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lot 2 : export réussi → « Fichier « … » créé. » ; repère « [à compléter] » → confirmation avant export", async () => {
    let cb: StreamChatCallbacks | null = null;
    vi.mocked(streamChat).mockImplementation((_req, c): StreamChatHandle => {
      cb = c;
      return { abort: vi.fn(), done: new Promise(() => {}) };
    });
    exportMock.exportCaseDocx.mockResolvedValue({ blob: new Blob(["PK"]), filename: "AFF-1-conclusions.docx" });
    renderAt("/cases/case-l2-export/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    act(() => {
      cb!.onDelta("Le salaire était de [à compléter] euros.");
    });
    await act(async () => {
      cb!.onComplete?.();
    });
    await waitFor(() => expect((screen.getByRole("button", { name: /Exporter en Word/i }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Exporter en Word/i }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("1 repère « [à compléter : …] » figure encore dans le texte");
    expect(exportMock.exportCaseDocx).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Exporter quand même" }));
    await waitFor(() => expect(exportMock.downloadBlob).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Fichier « AFF-1-conclusions.docx » créé.")).toBeTruthy();
  });

  it("export Word en échec : message clair en role=alert", async () => {
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      cb.onDelta("PAR CES MOTIFS");
      cb.onComplete?.();
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    exportMock.exportCaseDocx.mockRejectedValue(new Error("500"));
    renderAt("/cases/case-51/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Exporter en Word/i }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("L'export Word a échoué. Réessayez.");
    expect(exportMock.downloadBlob).not.toHaveBeenCalled();
  });

  it("export Word désactivé tant que le brouillon n'est pas enregistré, réactivé après « Réessayer »", async () => {
    putState.fail = true;
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      cb.onDelta("PAR CES MOTIFS");
      cb.onComplete?.();
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-52/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    expect(await screen.findByText("Non enregistré.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Exporter en Word/i }) as HTMLButtonElement).disabled).toBe(true);
    putState.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Réessayer l'enregistrement" }));
    await waitFor(() =>
      expect((screen.getByRole("button", { name: /Exporter en Word/i }) as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it("n° 13 : texte coupé → « Texte coupé » annoncé, export Word désactivé, rien d'enregistré", async () => {
    vi.mocked(streamChat).mockImplementation((_req, cb): StreamChatHandle => {
      cb.onDelta("PAR CES MOTIFS, il est demandé au");
      cb.onComplete?.({ truncated: true });
      return { abort: vi.fn(), done: Promise.resolve() };
    });
    renderAt("/cases/case-53/conclusions");
    fireEvent.click(screen.getByRole("button", { name: /Générer un brouillon/i }));
    const alert = await screen.findByText(/^Texte coupé avant la fin/);
    expect(alert.closest("[role=alert]")).toBeTruthy();
    expect(alert.textContent).toBe(
      "Texte coupé avant la fin : ce brouillon incomplet n'est pas enregistré. Relancez la rédaction.",
    );
    expect(screen.getByText("PAR CES MOTIFS, il est demandé au")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Exporter en Word/i }) as HTMLButtonElement).disabled).toBe(true);
    // La copie reste possible, mais le bouton dit que le texte est incomplet.
    expect(screen.getByRole("button", { name: "Copier le texte incomplet" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copier" })).toBeNull();
  });
});
