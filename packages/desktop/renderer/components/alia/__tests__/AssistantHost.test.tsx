import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { AliaProvider } from "../AliaProvider";
import { useAlia } from "../useAlia";

const aui = vi.hoisted(() => {
  const state = { settled: true, text: "", setText: vi.fn(), switchToNewThread: vi.fn() };
  state.setText.mockImplementation((t: string) => {
    state.text = t;
  });
  return state;
});
vi.mock("@assistant-ui/react", () => ({
  useAui: () => ({
    composer: () => ({ setText: aui.setText, getState: () => ({ text: aui.text }) }),
    threads: () => ({ switchToNewThread: aui.switchToNewThread }),
  }),
  useAuiState: (select: (s: unknown) => unknown) =>
    select({ threads: { isLoading: !aui.settled }, thread: { isLoading: false } }),
}));
vi.mock("@/hooks/useModels", () => ({ useModels: () => ({ data: [], loading: false, error: null }) }));
vi.mock("@/hooks/useStorageInfo", () => ({ useStorageInfo: () => ({ info: null }) }));
const ai = vi.hoisted(() => ({ value: { status: "online" } as { status: string; data?: { contextWindow?: number } } }));
vi.mock("@/hooks/useAiModelSettings", () => ({ useAiModelSettings: () => ai.value }));

const lifecycle = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }));
vi.mock("@/components/agent/PraxiaAgentRuntime", async () => {
  const React = await import("react");
  return {
    PraxiaAgentRuntime: ({ children }: { children: React.ReactNode }) => {
      React.useEffect(() => {
        lifecycle.mounts += 1;
        return () => {
          lifecycle.unmounts += 1;
        };
      }, []);
      return <div data-testid="runtime">{children}</div>;
    },
  };
});
vi.mock("@/components/agent/AgentThreadList", () => ({ AgentThreadList: () => <div data-testid="thread-list" /> }));
vi.mock("@/components/assistant-ui/thread", () => ({
  Thread: ({ stealFocus }: { stealFocus?: boolean }) => <div data-testid="thread" data-steal-focus={String(stealFocus)} />,
}));

import { AssistantHost } from "../AssistantHost";

afterEach(() => {
  cleanup();
  lifecycle.mounts = 0;
  lifecycle.unmounts = 0;
  aui.settled = true;
  aui.text = "";
  aui.setText.mockClear();
  aui.switchToNewThread.mockClear();
  ai.value = { status: "online" };
});

let navigateTo: (to: string) => void = () => {};
let alia!: ReturnType<typeof useAlia>;
function Probe() {
  const navigate = useNavigate();
  navigateTo = (to) => navigate(to);
  alia = useAlia();
  return null;
}

function renderAt(path: string) {
  return render(
    <AliaProvider>
      <MemoryRouter initialEntries={[path]}>
        <Probe />
        <AssistantHost />
      </MemoryRouter>
    </AliaProvider>,
  );
}

describe("AssistantHost — page pleine largeur", () => {
  it("en ligne, l'en-tête affiche la fenêtre de contexte du moteur en ligne", () => {
    ai.value = { status: "online", data: { contextWindow: 131072 } };
    renderAt("/assistant");
    expect(screen.getByText(/· 128k/)).toBeDefined();
  });

  it("n'est pas monté tant qu'on n'a pas ouvert /assistant", () => {
    renderAt("/dashboard");
    expect(screen.queryByTestId("runtime")).toBeNull();
    act(() => navigateTo("/assistant"));
    expect(screen.getByTestId("runtime")).toBeDefined();
  });

  it("affiche le titre, la portée cabinet, l'historique et la conversation dans le runtime", () => {
    renderAt("/assistant");
    expect(screen.getByRole("heading", { level: 1, name: "Assistant Praxia" })).toBeDefined();
    expect(screen.getByText("Tout le cabinet")).toBeDefined();
    const runtime = screen.getByTestId("runtime");
    expect(runtime.contains(screen.getByTestId("thread-list"))).toBe(true);
    expect(runtime.contains(screen.getByTestId("thread"))).toBe(true);
  });

  it("n'est pas un panneau latéral de 420 px", () => {
    renderAt("/assistant");
    expect(screen.queryByRole("complementary", { name: "Assistant Praxia" })).toBeNull();
    expect(document.querySelector(".w-\\[420px\\]")).toBeNull();
  });

  it("la conversation est dans une colonne de lecture bornée (pas de texte à 100 % de l'écran)", () => {
    renderAt("/assistant");
    const col = screen.getByTestId("thread").parentElement!;
    expect(col.className).toMatch(/max-w-\[/);
    expect(col.className).toContain("mx-auto");
  });

  it("DESIGN.md : H1 en text-2xl tracking-tight, pastille d'état en token success", () => {
    renderAt("/assistant");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.className).toContain("text-2xl");
    expect(h1.className).toContain("tracking-tight");
    expect(document.querySelector("[class*='emerald']")).toBeNull();
    expect(document.querySelector(".bg-success")).not.toBeNull();
  });

  it("a11y : l'historique est une navigation nommée, repliable", () => {
    renderAt("/assistant");
    const nav = screen.getByRole("navigation", { name: "Historique des conversations" });
    expect(nav.contains(screen.getByTestId("thread-list"))).toBe(true);
    const toggle = screen.getByRole("button", { name: "Historique des conversations" });
    fireEvent.click(toggle);
    expect(screen.queryByRole("navigation", { name: "Historique des conversations" })).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole("navigation", { name: "Historique des conversations" })).toBeDefined();
  });

  it("a11y : le composer ne reprend pas le focus (changement de fil, retour en bas) au titre", () => {
    renderAt("/assistant");
    expect(screen.getByTestId("thread").getAttribute("data-steal-focus")).toBe("false");
  });

  it("a11y : à l'arrivée sur la page, le focus va au titre", () => {
    renderAt("/dashboard");
    act(() => navigateTo("/assistant"));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("naviguer ailleurs ne démonte PAS le runtime : il est masqué, pas détruit", () => {
    renderAt("/assistant");
    expect(lifecycle.mounts).toBe(1);
    act(() => navigateTo("/cases/c1"));
    expect(lifecycle.unmounts).toBe(0);
    expect(screen.getByTestId("runtime").closest(".hidden")).not.toBeNull();
    act(() => navigateTo("/assistant"));
    expect(lifecycle.mounts).toBe(1);
    expect(lifecycle.unmounts).toBe(0);
    expect(screen.getByTestId("runtime").closest(".hidden")).toBeNull();
  });

  it("le brouillon n'est écrit dans le composer qu'une fois le fil stable", () => {
    aui.settled = false;
    renderAt("/dashboard");
    act(() => alia.setDraft("Question"));
    act(() => navigateTo("/assistant"));
    expect(aui.setText).not.toHaveBeenCalled();
    expect(alia.draft).toBe("Question");
  });

  it("un brouillon non consommé est vidé quand on quitte /assistant", () => {
    aui.settled = false;
    renderAt("/dashboard");
    act(() => alia.setDraft("Question restée en plan"));
    act(() => navigateTo("/assistant"));
    expect(alia.draft).toBe("Question restée en plan");
    act(() => navigateTo("/cases/c1"));
    expect(alia.draft).toBeNull();
    expect(aui.setText).not.toHaveBeenCalled();
  });

  it("fil stable : le brouillon est écrit dans le composer puis consommé", () => {
    renderAt("/dashboard");
    act(() => alia.setDraft("Question"));
    act(() => navigateTo("/assistant"));
    expect(aui.setText).toHaveBeenCalledWith("Question");
    expect(alia.draft).toBeNull();
  });

  it("brouillon déjà injecté puis abandonné : le composer est vidé quand on quitte /assistant", () => {
    renderAt("/dashboard");
    act(() => alia.setDraft("Question"));
    act(() => navigateTo("/assistant"));
    expect(aui.text).toBe("Question");
    act(() => navigateTo("/cases/c1"));
    expect(aui.text).toBe("");
  });

  it("le texte retouché par l'avocat n'est pas effacé en quittant la page", () => {
    renderAt("/dashboard");
    act(() => alia.setDraft("Question"));
    act(() => navigateTo("/assistant"));
    aui.text = "Question, que j'ai complétée";
    act(() => navigateTo("/cases/c1"));
    expect(aui.text).toBe("Question, que j'ai complétée");
  });
});

describe("AssistantHost — fil neuf demandé depuis une autre page", () => {
  it("ouvre un fil neuf une seule fois, et seulement après le chargement des fils", () => {
    aui.settled = false;
    renderAt("/settings/library-settings");
    act(() => alia.requestNewThread());
    act(() => navigateTo("/assistant"));
    expect(aui.switchToNewThread).not.toHaveBeenCalled();
    aui.settled = true;
    act(() => navigateTo("/dashboard"));
    act(() => navigateTo("/assistant"));
    expect(aui.switchToNewThread).toHaveBeenCalledTimes(1);
    expect(alia.newThreadRequested).toBe(false);
    act(() => navigateTo("/dashboard"));
    act(() => navigateTo("/assistant"));
    expect(aui.switchToNewThread).toHaveBeenCalledTimes(1);
  });
});
