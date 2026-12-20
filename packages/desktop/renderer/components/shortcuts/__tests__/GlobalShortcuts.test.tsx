import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";

const palette = vi.hoisted(() => ({ isOpen: false, toggle: vi.fn(), close: vi.fn() }));
vi.mock("@/components/command-palette/CommandPaletteProvider", () => ({ useCommandPalette: () => palette }));

import { GlobalShortcuts } from "../GlobalShortcuts";

afterEach(() => {
  cleanup();
  palette.isOpen = false;
  palette.close.mockClear();
});

function Where() {
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="where">{useLocation().pathname}</p>
      <button onClick={() => navigate(-1)}>retour</button>
    </>
  );
}

function renderAt(path: string, history: string[] = [path]) {
  return render(
    <MemoryRouter initialEntries={history} initialIndex={history.length - 1}>
      <GlobalShortcuts />
      <Where />
    </MemoryRouter>,
  );
}

describe("GlobalShortcuts", () => {
  it("⌘L ouvre la page /assistant", () => {
    renderAt("/dashboard");
    fireEvent.keyDown(window, { key: "l", metaKey: true, ctrlKey: true });
    expect(screen.getByTestId("where").textContent).toBe("/assistant");
  });

  it("Échap ferme la palette ouverte, sans quitter la page courante", () => {
    palette.isOpen = true;
    renderAt("/assistant");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(palette.close).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("where").textContent).toBe("/assistant");
  });

  it("⌘L déjà sur /assistant : pas de doublon dans l'historique", () => {
    renderAt("/assistant", ["/dashboard", "/assistant"]);
    fireEvent.keyDown(window, { key: "l", metaKey: true, ctrlKey: true });
    expect(screen.getByTestId("where").textContent).toBe("/assistant");
    fireEvent.click(screen.getByText("retour"));
    expect(screen.getByTestId("where").textContent).toBe("/dashboard");
  });
});
