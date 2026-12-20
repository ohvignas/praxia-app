import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AliaProvider } from "@/components/alia/AliaProvider";
import { useAlia } from "@/components/alia/useAlia";
import type { LegalApiHealthResult } from "../../../praxia-bridge.d";
import { LibrarySettingsSection } from "../LibrarySettingsSection";

const CONNECTED: LegalApiHealthResult = {
  kind: "ok",
  checkedAt: "2026-11-16T10:00:00.000Z",
  health: {
    ok: true,
    phase: "ready",
    baseVersion: "dila-legi-20261108",
    builtAt: "2026-11-16T04:01:43.813Z",
    sourceKind: "dila-legi",
    docCount: 45529,
    sources: null,
  },
};
const OFFLINE: LegalApiHealthResult = { kind: "offline", checkedAt: "2026-11-16T10:00:00.000Z" };

const getLegalApiHealth = vi.fn<() => Promise<LegalApiHealthResult>>();
let alia!: ReturnType<typeof useAlia>;
function AliaProbe() {
  alia = useAlia();
  return null;
}

function renderPanel() {
  return render(
    <AliaProvider>
      <AliaProbe />
      <MemoryRouter initialEntries={["/settings/library-settings"]}>
        <Routes>
          <Route path="/settings/:section" element={<LibrarySettingsSection />} />
          <Route path="/assistant" element={<p>page assistant</p>} />
        </Routes>
      </MemoryRouter>
    </AliaProvider>,
  );
}

beforeEach(() => {
  getLegalApiHealth.mockReset();
  (window as unknown as { praxia: unknown }).praxia = { getLegalApiHealth };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

describe("LibrarySettingsSection — bibliothèque en ligne", () => {
  it("connecté : France avec drapeau, version et date servies, aucun bouton Installer", async () => {
    getLegalApiHealth.mockResolvedValue(CONNECTED);
    renderPanel();
    expect(await screen.findByText("Connecté")).toBeDefined();
    expect(screen.getByRole("img", { name: "Drapeau : France" }).textContent).toBe("🇫🇷");
    expect(screen.getByText("dila-legi-20261108")).toBeDefined();
    expect(screen.getByText(/mise à jour : 16 novembre 2026/)).toBeDefined();
    expect(screen.queryByRole("button", { name: /installer/i })).toBeNull();
    expect(screen.queryByText(/télécharger le corpus|Lancez l'installation|Go\)/i)).toBeNull();
  });

  it("hors ligne : état clair, aucune version inventée", async () => {
    getLegalApiHealth.mockResolvedValue(OFFLINE);
    renderPanel();
    expect(await screen.findByText("Hors ligne")).toBeDefined();
    expect(screen.getByText(/Version servie : en préparation/)).toBeDefined();
    expect(screen.queryByText("dila-legi-20261108")).toBeNull();
  });

  it("se rafraîchit seul toutes les minutes et à la demande", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getLegalApiHealth.mockResolvedValueOnce(CONNECTED).mockResolvedValue(OFFLINE);
    renderPanel();
    await waitFor(() => expect(screen.getByText("Connecté")).toBeDefined());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await waitFor(() => expect(screen.getByText("Hors ligne")).toBeDefined());
    const calls = getLegalApiHealth.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /actualiser/i }));
    await waitFor(() => expect(getLegalApiHealth.mock.calls.length).toBe(calls + 1));
  });

  it("liste dépliable des sources, « en préparation » sans donnée", async () => {
    getLegalApiHealth.mockResolvedValue(OFFLINE);
    renderPanel();
    await screen.findByText("Hors ligne");
    const toggle = screen.getByRole("button", { name: /Sources contenues/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list", { name: "Sources contenues" })).toBeNull();
    fireEvent.click(toggle);
    const list = screen.getByRole("list", { name: "Sources contenues" });
    expect(list.textContent).toContain("KALI");
    expect(list.textContent).toContain("BOFiP");
    expect(list.textContent).not.toMatch(/\d+ %/);
    expect(list.textContent).toContain("en préparation");
  });

  it("une source absente de la base servie est dite « Non servie », pas « en préparation »", async () => {
    getLegalApiHealth.mockResolvedValue({
      ...CONNECTED,
      health: {
        ...CONNECTED.health,
        sourceKind: "server-bases",
        sources: [
          { id: "kali", lastUpdate: "2026-11-15", documents: 10, coveragePercent: null, served: true },
          { id: "jade", lastUpdate: null, documents: null, coveragePercent: null, served: false },
        ],
      },
    });
    renderPanel();
    await screen.findByText("Connecté");
    fireEvent.click(screen.getByRole("button", { name: /Sources contenues/ }));
    const items = screen.getAllByRole("listitem");
    const jade = items.find((li) => li.textContent?.includes("JADE"))!;
    expect(jade.getAttribute("data-state")).toBe("not-served");
    expect(jade.textContent).toContain("Non servie");
    expect(jade.textContent).not.toContain("en préparation");
    const kali = items.find((li) => li.textContent?.includes("KALI"))!;
    expect(kali.getAttribute("data-state")).toBe("ready");
    expect(kali.textContent).toContain("15 novembre 2026");
    expect(kali.textContent).toContain("non mesurée");
  });

  it("« Discuter avec l'IA » ouvre une nouvelle conversation dans l'assistant", async () => {
    getLegalApiHealth.mockResolvedValue(CONNECTED);
    renderPanel();
    await screen.findByText("Connecté");
    fireEvent.click(screen.getByRole("button", { name: "Discuter avec l'IA" }));
    expect(await screen.findByText("page assistant")).toBeDefined();
    expect(alia.newThreadRequested).toBe(true);
  });

  it("sans pont natif : état indisponible, aucune requête", () => {
    delete (window as unknown as { praxia?: unknown }).praxia;
    renderPanel();
    expect(screen.getByText("Bibliothèque indisponible")).toBeDefined();
  });
});
