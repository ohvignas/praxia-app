import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReleaseNote, PraxiaBridge } from "../../../praxia-bridge.d";
import { ReleaseNotesSection } from "../ReleaseNotesSection";

const getReleaseNotes = vi.fn();

beforeEach(() => {
  getReleaseNotes.mockReset();
  (window as { praxia?: Partial<PraxiaBridge> }).praxia = { getReleaseNotes };
});
afterEach(() => {
  cleanup();
  delete (window as { praxia?: Partial<PraxiaBridge> }).praxia;
});

describe("ReleaseNotesSection", () => {
  it("liste les versions et leurs notes", async () => {
    const releases: ReleaseNote[] = [
      { version: "0.1.3", date: "2026-06-22", notes: ["Auto-updater de l'app", "Correctifs divers"] },
      { version: "0.1.2", date: "2026-06-10", notes: ["Client email"] },
    ];
    getReleaseNotes.mockResolvedValue({ releases });

    render(<ReleaseNotesSection />);

    await waitFor(() => expect(screen.getByText("v0.1.3")).toBeTruthy());
    expect(screen.getByText("v0.1.2")).toBeTruthy();
    expect(screen.getByText("Auto-updater de l'app")).toBeTruthy();
    expect(screen.getByText("Client email")).toBeTruthy();
    // La version la plus récente est marquée « actuelle ».
    expect(screen.getByText(/Version actuelle/i)).toBeTruthy();
  });

  it("affiche un état vide quand aucune note n'est disponible", async () => {
    getReleaseNotes.mockResolvedValue({ releases: [] });

    render(<ReleaseNotesSection />);

    await waitFor(() => expect(screen.getByText(/Aucune note disponible/i)).toBeTruthy());
    expect(screen.queryByText(/v0\./)).toBeNull();
    expect(
      screen.getByText("L'historique des versions n'a pas pu être affiché. Réessayez plus tard."),
    ).toBeTruthy();
  });
});
