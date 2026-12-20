import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, act, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

type Pack = { jurisdiction_id: string };
type StatusMock = { loading: boolean; packs: Pack[] | null; online?: string[]; refresh: () => void };
const status = vi.hoisted((): { current: StatusMock } => ({
  current: { loading: false, packs: [], refresh: vi.fn() },
}));
const caseDetail = vi.hoisted(() => ({
  current: { data: null as { jurisdiction_id: string | null } | null, loading: false, error: null as Error | null },
}));
const cabinetJurisdiction = vi.hoisted(() => ({ current: null as string | null }));
const download = vi.hoisted(() => ({ packReady: false }));
const getStatus = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock("@/hooks/useLegalLibraryStatus", () => ({ useLegalLibraryStatus: () => status.current }));
vi.mock("@/hooks/useDownloadProgress", () => ({ useDownloadProgress: () => ({ packReady: download.packReady }) }));
vi.mock("@/hooks/useCaseDetail", () => ({ useCaseDetail: () => caseDetail.current }));

import { LibraryMissingNotice } from "../LibraryMissingNotice";

beforeEach(() => {
  status.current = { loading: false, packs: [], refresh: vi.fn() };
  caseDetail.current = { data: null, loading: false, error: null };
  cabinetJurisdiction.current = null;
  download.packReady = false;
  getStatus.fn = vi.fn(() => Promise.resolve({ selectedJurisdictionId: cabinetJurisdiction.current }));
  (window as unknown as { praxia: unknown }).praxia = { getLegalKnowledgeStatus: getStatus.fn };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

function renderNotice(props: { caseId?: string; jurisdictionId?: string } = {}) {
  return render(
    <MemoryRouter>
      <LibraryMissingNotice {...props} />
    </MemoryRouter>,
  );
}

describe("LibraryMissingNotice", () => {
  it("juridiction du cabinet sans pack : alerte avec lien vers Réglages › Bibliothèque", async () => {
    cabinetJurisdiction.current = "FR";
    renderNotice();
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain(
      "Bibliothèque juridique non installée : les réponses ne sont pas vérifiées dans les textes.",
    );
    expect(screen.getByRole("link", { name: /bibliothèque/i }).getAttribute("href")).toBe("/settings/library-settings");
  });

  it("juridiction du cabinet installée : pas d'alerte", async () => {
    cabinetJurisdiction.current = "FR";
    status.current = { loading: false, packs: [{ jurisdiction_id: "FR" }], refresh: vi.fn() };
    renderNotice();
    await waitFor(() => expect(getStatus.fn).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("juridiction servie par la bibliothèque en ligne, sans pack local : pas d'alerte", async () => {
    cabinetJurisdiction.current = "FR";
    status.current = { loading: false, packs: [], online: ["FR"], refresh: vi.fn() };
    renderNotice();
    await waitFor(() => expect(getStatus.fn).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("dossier d'une juridiction ni installée ni servie en ligne : alerte", async () => {
    caseDetail.current = { data: { jurisdiction_id: "BE" }, loading: false, error: null };
    status.current = { loading: false, packs: [], online: ["FR"], refresh: vi.fn() };
    renderNotice({ caseId: "c1" });
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("aucune juridiction résolue (comme le serveur) : pas d'alerte", async () => {
    renderNotice();
    await waitFor(() => expect(getStatus.fn).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("dossier d'une juridiction sans pack alors qu'un autre pack est installé : alerte", async () => {
    caseDetail.current = { data: { jurisdiction_id: "BE" }, loading: false, error: null };
    status.current = { loading: false, packs: [{ jurisdiction_id: "FR" }], refresh: vi.fn() };
    renderNotice({ caseId: "c1" });
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("dossier sans juridiction : retombe sur celle du cabinet", async () => {
    caseDetail.current = { data: { jurisdiction_id: null }, loading: false, error: null };
    cabinetJurisdiction.current = "FR";
    renderNotice({ caseId: "c1" });
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("dossier en cours de chargement : pas d'alerte", async () => {
    caseDetail.current = { data: null, loading: true, error: null };
    cabinetJurisdiction.current = "FR";
    renderNotice({ caseId: "c1" });
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("juridiction précise présente : masqué", async () => {
    status.current = { loading: false, packs: [{ jurisdiction_id: "FR" }], refresh: vi.fn() };
    renderNotice({ jurisdictionId: "FR" });
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("juridiction précise absente alors qu'un autre pack est installé : alerte", async () => {
    status.current = { loading: false, packs: [{ jurisdiction_id: "FR" }], refresh: vi.fn() };
    renderNotice({ jurisdictionId: "BE" });
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("masqué pendant le chargement ou si le statut est injoignable", async () => {
    cabinetJurisdiction.current = "FR";
    status.current = { loading: true, packs: null, refresh: vi.fn() };
    const { unmount } = renderNotice();
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
    unmount();
    status.current = { loading: false, packs: null, refresh: vi.fn() };
    renderNotice();
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("relit le statut au retour de focus de la fenêtre : l'alerte disparaît après installation", async () => {
    const refresh = vi.fn();
    status.current = { loading: false, packs: [], refresh };
    cabinetJurisdiction.current = "FR";
    const { rerender } = renderNotice();
    expect(await screen.findByRole("status")).toBeTruthy();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(refresh).toHaveBeenCalledTimes(1);

    status.current = { loading: false, packs: [{ jurisdiction_id: "FR" }], refresh };
    rerender(
      <MemoryRouter>
        <LibraryMissingNotice />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("dossier dont le chargement a échoué : pas de repli silencieux sur le cabinet", async () => {
    caseDetail.current = { data: null, loading: false, error: new Error("boom") };
    cabinetJurisdiction.current = "FR";
    renderNotice({ caseId: "c1" });
    await waitFor(() => expect(getStatus.fn).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("fin d'installation d'un pack (packReady) : relit le statut et l'alerte disparaît", async () => {
    const refresh = vi.fn();
    status.current = { loading: false, packs: [], refresh };
    cabinetJurisdiction.current = "FR";
    const { rerender } = renderNotice();
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();

    download.packReady = true;
    status.current = { loading: false, packs: [{ jurisdiction_id: "FR" }], refresh };
    rerender(
      <MemoryRouter>
        <LibraryMissingNotice />
      </MemoryRouter>,
    );
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("changement de pays dans Réglages : la juridiction du cabinet est relue (focus, packReady)", async () => {
    status.current = { loading: false, packs: [{ jurisdiction_id: "FR" }], refresh: vi.fn() };
    cabinetJurisdiction.current = "FR";
    renderNotice();
    await waitFor(() => expect(getStatus.fn).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();

    cabinetJurisdiction.current = "BE";
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(getStatus.fn).toHaveBeenCalledTimes(2);
  });
});
