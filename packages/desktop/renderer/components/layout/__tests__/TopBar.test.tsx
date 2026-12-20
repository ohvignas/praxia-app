import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { TopBar } from "../TopBar";
import type { UseProfileResult } from "@/hooks/useProfile";
import type { UseAccountIdentityResult } from "@/hooks/useAccountIdentity";

// Mutable identity state so each test drives real-vs-absent identity deterministically.
const profileState = vi.hoisted<{ current: UseProfileResult }>(() => ({
  current: { data: null, loading: false, error: null, reload: () => {} },
}));
const accountState = vi.hoisted<{ current: UseAccountIdentityResult }>(() => ({
  current: { identity: null, loading: false, unavailable: true },
}));

vi.mock("../useNotifications", () => ({
  useNotifications: () => ({ items: [], unread: 0, reload: () => Promise.resolve(), markRead: () => Promise.resolve(), markAllRead: () => Promise.resolve() }),
}));
vi.mock("@/components/command-palette/CommandPaletteProvider", () => ({ useCommandPalette: () => ({ open: () => {} }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => profileState.current }));
vi.mock("@/hooks/useAccountIdentity", () => ({ useAccountIdentity: () => accountState.current }));

beforeEach(() => {
  profileState.current = { data: null, loading: false, error: null, reload: () => {} };
  accountState.current = { identity: null, loading: false, unavailable: true };
});
afterEach(() => cleanup());

const PROFILE = {
  display_name: "Maître Jean Dupont",
  barreau: "Paris",
  toque: "C1234",
  specialties: [],
  phone: "",
  email: "",
  updated_at: null,
};

describe("TopBar popovers", () => {
  it("shows an honest empty state when Notifications is opened", () => {
    const { getByLabelText, getByText } = render(<MemoryRouter><TopBar /></MemoryRouter>);
    fireEvent.click(getByLabelText("Notifications"));
    expect(getByText(/Aucune notification/i)).toBeTruthy();
  });
  it("shows identity and a Réglages link when Profil is opened", () => {
    const { getByLabelText, getByText } = render(<MemoryRouter><TopBar /></MemoryRouter>);
    fireEvent.click(getByLabelText("Profil"));
    expect(getByText("Réglages")).toBeTruthy();
  });

  it("falls back to a NEUTRAL identity (never the hardcoded HV / Cabinet Praxia) when nothing is configured", () => {
    const { getByLabelText, getByText, queryByText } = render(<MemoryRouter><TopBar /></MemoryRouter>);
    // No fabricated initials in the avatar trigger.
    expect(getByLabelText("Profil").textContent).not.toContain("HV");
    fireEvent.click(getByLabelText("Profil"));
    // Honest placeholders instead of the old hardcoded cabinet.
    expect(getByText("Compléter mon profil").closest("a")?.getAttribute("href")).toBe("/settings/profile");
    expect(getByText("Session locale")).toBeTruthy();
    expect(queryByText("Cabinet Praxia")).toBeNull();
  });

  it("derives initials from the profile name and the email line from the account identity", () => {
    profileState.current = { data: PROFILE, loading: false, error: null, reload: () => {} };
    accountState.current = {
      identity: { email: "jean@cabinet.fr", seat: 1, status: "active" },
      loading: false,
      unavailable: false,
    };
    const { getByLabelText, getByText } = render(<MemoryRouter><TopBar /></MemoryRouter>);
    // Initials from the first two name tokens ("Maître Jean" → "MJ").
    expect(getByLabelText("Profil").textContent).toBe("MJ");
    fireEvent.click(getByLabelText("Profil"));
    expect(getByText("Maître Jean Dupont")).toBeTruthy();
    expect(getByText("jean@cabinet.fr")).toBeTruthy();
  });

  it("Échap ferme la popover Profil et rend le focus au bouton", () => {
    const { getByLabelText, queryByRole } = render(<MemoryRouter><TopBar /></MemoryRouter>);
    const trigger = getByLabelText("Profil");
    fireEvent.click(trigger);
    expect(queryByRole("dialog", { name: "Profil" })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(queryByRole("dialog", { name: "Profil" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("changer de page ferme la popover Notifications", () => {
    function Go() {
      const navigate = useNavigate();
      return <button onClick={() => navigate("/autre")}>aller</button>;
    }
    const { getByLabelText, getByText, queryByRole } = render(<MemoryRouter><TopBar /><Go /></MemoryRouter>);
    fireEvent.click(getByLabelText("Notifications"));
    expect(queryByRole("dialog", { name: "Notifications" })).toBeTruthy();
    fireEvent.click(getByText("aller"));
    expect(queryByRole("dialog", { name: "Notifications" })).toBeNull();
  });

  it("lot 4 F-19 : le bouton de l'assistant porte le nom affiché « Demander à Praxia »", () => {
    const { getByRole } = render(<MemoryRouter><TopBar /></MemoryRouter>);
    expect(getByRole("button", { name: "Demander à Praxia" })).toBeTruthy();
  });

  it("déjà sur /assistant : le bouton n'ajoute pas d'entrée d'historique", () => {
    function Where() {
      const navigate = useNavigate();
      return (
        <>
          <p data-testid="where">{useLocation().pathname}</p>
          <button onClick={() => navigate(-1)}>retour</button>
        </>
      );
    }
    const { getByRole, getByTestId, getByText } = render(
      <MemoryRouter initialEntries={["/dashboard", "/assistant"]} initialIndex={1}>
        <TopBar />
        <Where />
      </MemoryRouter>,
    );
    fireEvent.click(getByRole("button", { name: "Demander à Praxia" }));
    expect(getByTestId("where").textContent).toBe("/assistant");
    fireEvent.click(getByText("retour"));
    expect(getByTestId("where").textContent).toBe("/dashboard");
  });

  it("« Demander à Praxia » ouvre la page /assistant (plus de panneau latéral)", () => {
    function Where() {
      return <p data-testid="where">{useLocation().pathname}</p>;
    }
    const { getByRole, getByTestId } = render(<MemoryRouter initialEntries={["/dashboard"]}><TopBar /><Where /></MemoryRouter>);
    expect(getByRole("button", { name: "Demander à Praxia" }).getAttribute("data-tour-id")).toBe("assistant");
    fireEvent.click(getByRole("button", { name: "Demander à Praxia" }));
    expect(getByTestId("where").textContent).toBe("/assistant");
  });
});
