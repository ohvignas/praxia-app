import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useAlia } from "@/components/alia/useAlia";
import { AliaProvider } from "@/components/alia/AliaProvider";
import { CommandPalette } from "../CommandPalette";

vi.mock("@/hooks/useCases", () => ({
  useCases: () => ({
    data: [{ id: "c1", client: "Société Bernard SARL", ref: "2024/0152", matter: "Recouvrement", pieces: 0, initials: "SB", tone: "primary", updated: "i" }],
    loading: false, error: null, reload: () => {},
  }),
}));

const pieceSearch = vi.hoisted(() => ({ hits: [] as unknown[], loading: false, unavailable: false }));
vi.mock("@/hooks/usePieceSearch", () => ({ usePieceSearch: () => pieceSearch }));

const navigateMock = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigateMock,
}));

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <AliaProvider>
      <MemoryRouter>{children}</MemoryRouter>
    </AliaProvider>
  );
}

afterEach(() => { cleanup(); pieceSearch.hits = []; pieceSearch.loading = false; pieceSearch.unavailable = false; navigateMock.mockClear(); });

describe("CommandPalette", () => {
  it("renders all 6 action labels when open", () => {
    const { getByText } = render(
      <CommandPalette open={true} onClose={() => {}} />,
      { wrapper: Wrapper },
    );

    expect(getByText("Aller au tableau de bord")).toBeDefined();
    expect(getByText("Aller aux affaires")).toBeDefined();
    expect(getByText("Aller aux clients")).toBeDefined();
    expect(getByText("Aller à la bibliothèque")).toBeDefined();
    expect(getByText("Ouvrir Praxia")).toBeDefined();
    expect(getByText("Ouvrir les réglages")).toBeDefined();
  });

  it("calls onClose when the backdrop overlay is clicked", () => {
    const onClose = vi.fn();
    const { container } = render(
      <CommandPalette open={true} onClose={onClose} />,
      { wrapper: Wrapper },
    );

    // The backdrop is the first child: the outermost div with role="dialog"
    const backdrop = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when an action row is clicked", () => {
    const onClose = vi.fn();
    const { getByText } = render(
      <CommandPalette open={true} onClose={onClose} />,
      { wrapper: Wrapper },
    );

    fireEvent.click(getByText("Aller au tableau de bord"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not render the overlay when open=false", () => {
    const { container } = render(
      <CommandPalette open={false} onClose={() => {}} />,
      { wrapper: Wrapper },
    );

    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows a matching case when searching and hides 'Aucun résultat'", () => {
    const { getByLabelText, getByText, queryByText } = render(
      <CommandPalette open={true} onClose={() => {}} />,
      { wrapper: Wrapper },
    );

    const input = getByLabelText("Recherche universelle", { selector: "input" });
    fireEvent.change(input, { target: { value: "Bernard" } });

    expect(getByText(/Société Bernard SARL/)).toBeDefined();
    expect(queryByText("Aucun résultat.")).toBeNull();
  });

  it("propose Nouvelle affaire et Nouveau client sans saisie", () => {
    render(<CommandPalette open={true} onClose={() => {}} />, { wrapper: Wrapper });
    fireEvent.click(screen.getByRole("option", { name: "Nouvelle affaire" }));
    expect(navigateMock).toHaveBeenCalledWith("/cases/new");
    expect(screen.getByRole("option", { name: "Nouveau client" })).toBeDefined();
  });

  it("section « Dans les pièces » avec la pièce trouvée, qui ouvre le lecteur au passage", () => {
    pieceSearch.hits = [{
      caseId: "c2", caseReference: "AFF-2026-0002", clientName: "X", documentId: "d9",
      sourceLabel: "convocation-prudhommes.txt", excerpt: "…société Servient devant le conseil…",
    }];
    render(<CommandPalette open={true} onClose={() => {}} />, { wrapper: Wrapper });
    expect(screen.getByText("Dans les pièces")).toBeDefined();
    fireEvent.click(screen.getByRole("option", { name: "convocation-prudhommes.txt · AFF-2026-0002" }));
    expect(navigateMock).toHaveBeenCalledWith(
      `/cases/c2/pieces/d9?passage=${encodeURIComponent("société Servient devant le conseil")}`,
    );
  });

  it("aucun résultat : propose « Demander à Praxia : « zzqx » » et pré-remplit l'assistant", () => {
    let draft: string | null = null;
    function Probe() {
      draft = useAlia().draft;
      return null;
    }
    render(<><Probe /><CommandPalette open={true} onClose={() => {}} /></>, { wrapper: Wrapper });
    fireEvent.change(screen.getByLabelText("Recherche universelle", { selector: "input" }), { target: { value: "zzqx" } });
    fireEvent.click(screen.getByRole("option", { name: "Demander à Praxia : « zzqx »" }));
    expect(draft).toBe("zzqx");
    expect(navigateMock).toHaveBeenCalledWith("/assistant", { replace: false });
  });

  it("déjà sur /assistant : « Ouvrir Praxia » et « Demander à Praxia » remplacent l'entrée d'historique", () => {
    const OnAssistant = ({ children }: { children: React.ReactNode }) => (
      <AliaProvider>
        <MemoryRouter initialEntries={["/assistant"]}>{children}</MemoryRouter>
      </AliaProvider>
    );
    const first = render(<CommandPalette open={true} onClose={() => {}} />, { wrapper: OnAssistant });
    fireEvent.click(screen.getByRole("option", { name: "Ouvrir Praxia" }));
    expect(navigateMock).toHaveBeenCalledWith("/assistant", { replace: true });
    first.unmount();
    navigateMock.mockClear();
    render(<CommandPalette open={true} onClose={() => {}} />, { wrapper: OnAssistant });
    fireEvent.change(screen.getByLabelText("Recherche universelle", { selector: "input" }), { target: { value: "zzqx" } });
    fireEvent.click(screen.getByRole("option", { name: "Demander à Praxia : « zzqx »" }));
    expect(navigateMock).toHaveBeenCalledWith("/assistant", { replace: true });
  });

  it("« Ouvrir Praxia » navigue vers la page /assistant", () => {
    const onClose = vi.fn();
    render(<CommandPalette open={true} onClose={onClose} />, { wrapper: Wrapper });
    fireEvent.click(screen.getByRole("option", { name: "Ouvrir Praxia" }));
    expect(navigateMock).toHaveBeenCalledWith("/assistant", { replace: false });
    expect(onClose).toHaveBeenCalled();
  });

  it("liste accessible", () => {
    render(<CommandPalette open={true} onClose={() => {}} />, { wrapper: Wrapper });
    expect(screen.getByRole("listbox")).toBeDefined();
    expect(screen.getByText(/résultat/).closest("[aria-live='polite']")).not.toBeNull();
  });

  it("recherche indisponible : ligne dédiée, pas de repli « Demander à Praxia »", () => {
    pieceSearch.unavailable = true;
    render(<CommandPalette open={true} onClose={() => {}} />, { wrapper: Wrapper });
    fireEvent.change(screen.getByLabelText("Recherche universelle", { selector: "input" }), { target: { value: "zzqx" } });
    expect(screen.getByText("Recherche dans les pièces indisponible pour le moment.")).toBeDefined();
    expect(screen.queryByRole("option", { name: /Demander à Praxia/ })).toBeNull();
  });

  it("recherche en cours : pas de repli « Demander à Praxia »", () => {
    pieceSearch.loading = true;
    render(<CommandPalette open={true} onClose={() => {}} />, { wrapper: Wrapper });
    fireEvent.change(screen.getByLabelText("Recherche universelle", { selector: "input" }), { target: { value: "zzqx" } });
    expect(screen.queryByRole("option", { name: /Demander à Praxia/ })).toBeNull();
  });
});
