import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { AliaProvider } from "@/components/alia/AliaProvider";

vi.mock("@/components/layout/TopBar", () => ({ TopBar: () => null }));
vi.mock("@/components/layout/Sidebar", () => ({ Sidebar: () => null }));
vi.mock("@/components/LegalPackUpdateBanner", () => ({ LegalPackUpdateBanner: () => null }));
vi.mock("@/components/common/AppUpdateBanner", () => ({ AppUpdateBanner: () => null }));
vi.mock("@/components/layout/PraxiaLinkClientBanner", () => ({ PraxiaLinkClientBanner: () => null }));
vi.mock("@/components/tour/GuidedTour", () => ({ GuidedTour: () => null }));
vi.mock("@/hooks/useMailAutoSync", () => ({ useMailAutoSync: () => {} }));
vi.mock("@/hooks/useDeadlineReminders", () => ({ useDeadlineReminders: () => {} }));
vi.mock("@/hooks/useModels", () => ({ useModels: () => ({ data: [], loading: false, error: null }) }));
vi.mock("@/hooks/useStorageInfo", () => ({ useStorageInfo: () => ({ info: null }) }));
vi.mock("@/hooks/useAiModelSettings", () => ({ useAiModelSettings: () => ({ status: "online", online: true }) }));
vi.mock("@assistant-ui/react", () => ({
  useAui: () => ({ composer: () => ({ setText: () => {}, getState: () => ({ text: "" }) }) }),
  useAuiState: () => true,
}));
// Le runtime de l'assistant plante au rendu : l'erreur doit rester confinée à sa surface.
vi.mock("@/components/agent/PraxiaAgentRuntime", () => ({
  PraxiaAgentRuntime: () => {
    throw new Error("assistant cassé");
  },
}));
vi.mock("@/components/agent/AgentThreadList", () => ({ AgentThreadList: () => null }));
vi.mock("@/components/assistant-ui/thread", () => ({ Thread: () => null }));

import { Layout } from "../Layout";

afterEach(cleanup);

let navigateTo: (to: string) => void = () => {};
function Nav() {
  const navigate = useNavigate();
  navigateTo = (to) => navigate(to);
  return null;
}

function renderApp(path: string) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  return render(
    <AliaProvider>
      <MemoryRouter initialEntries={[path]}>
        <Nav />
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route path="dashboard" element={<p>Tableau de bord visible</p>} />
            <Route path="assistant" element={null} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AliaProvider>,
  );
}

describe("Layout — surface assistant", () => {
  it("sur /assistant, l'erreur du runtime s'affiche dans la surface", () => {
    renderApp("/assistant");
    // Le cadre d'erreur s'affiche dans la surface ; le message technique de l'exception, lui, n'est plus montré.
    expect(screen.getByText("Une erreur s'est produite")).toBeDefined();
    expect(screen.queryByText("assistant cassé")).toBeNull();
  });

  it("une erreur levée par l'assistant en arrière-plan reste invisible sur les autres pages", () => {
    renderApp("/assistant");
    act(() => navigateTo("/dashboard"));
    expect(screen.getByText("Tableau de bord visible")).toBeDefined();
    // Le message d'erreur est masqué avec la surface : rien sous le tableau de bord.
    const hidden = (el: Element | null) => el === null || el.closest(".hidden") !== null;
    expect(hidden(screen.queryByText("assistant cassé"))).toBe(true);
    expect(hidden(screen.queryByText("Une erreur s'est produite"))).toBe(true);
  });

  it("une erreur dans l'assistant n'efface pas la page courante (Outlet)", () => {
    renderApp("/dashboard");
    act(() => navigateTo("/assistant"));
    act(() => navigateTo("/dashboard"));
    expect(screen.getByText("Tableau de bord visible")).toBeDefined();
  });
});
