import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// La route passe à l'onglet Rechercher ce que le serveur annonce (« décisions qui citent ») ; hors ligne : jamais.
vi.mock("@/components/library/LibrarySearchTab", () => ({
  LibrarySearchTab: ({ citingDecisions }: { citingDecisions?: boolean }) => <div data-testid="search-tab">citing:{String(citingDecisions)}</div>,
}));
vi.mock("@/components/library/LibraryBrowseTab", () => ({ LibraryBrowseTab: () => null }));
vi.mock("@/components/library/LibraryAssistantTab", () => ({ LibraryAssistantTab: () => null }));
vi.mock("@/hooks/useDownloadProgress", () => ({
  useDownloadProgress: () => ({ model: null, pack: null, packReady: false, packError: null, dismissPackError: () => {}, active: false }),
  formatEta: (s: number) => `~${Math.round(s)} s`,
}));
const status = vi.hoisted(() => ({ online: ["FR"] as string[] }));
vi.mock("@/hooks/useLegalLibraryStatus", () => ({
  useLegalLibraryStatus: () => ({
    loading: false, online: status.online, error: null, lastSyncedAt: null, fallbackToFixture: false, refresh: () => {}, caseLawPending: false,
    packs: status.online.length > 0 ? [] : [{ jurisdiction_id: "FR", installed: true }],
  }),
}));
const cap = vi.hoisted(() => ({ value: true, calls: [] as Array<string | null> }));
vi.mock("@/hooks/useCitingDecisionsCapability", () => ({
  useCitingDecisionsCapability: (jur: string | null) => {
    cap.calls.push(jur);
    return jur !== null && cap.value;
  },
}));

import { LibraryRoute } from "../LibraryRoute";

afterEach(() => {
  cleanup();
  cap.calls = [];
});

const renderRoute = () => render(<MemoryRouter><LibraryRoute /></MemoryRouter>);

describe("LibraryRoute — capacité « décisions qui citent »", () => {
  it("en ligne : la capacité annoncée est passée à l'onglet Rechercher", () => {
    status.online = ["FR"];
    cap.value = true;
    expect(renderRoute().getByTestId("search-tab").textContent).toBe("citing:true");
    cap.value = false;
    cleanup();
    expect(renderRoute().getByTestId("search-tab").textContent).toBe("citing:false");
  });

  it("pack local (hors ligne) : jamais demandée, bouton masqué", () => {
    status.online = [];
    cap.value = true;
    expect(renderRoute().getByTestId("search-tab").textContent).toBe("citing:false");
    expect(cap.calls.every((j) => j === null)).toBe(true);
  });
});
