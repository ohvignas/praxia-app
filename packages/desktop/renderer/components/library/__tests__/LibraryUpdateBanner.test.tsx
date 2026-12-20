import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { LibraryUpdateBanner } from "../LibraryUpdateBanner";
import type { LibraryNewVersion, PraxiaBridge, ReleaseNotes } from "../../../praxia-bridge.d";

type NewVersionCb = (info: LibraryNewVersion) => void;

function setBridge(over: Partial<PraxiaBridge>): void {
  (window as unknown as { praxia?: Partial<PraxiaBridge> }).praxia = over;
}

const notes: ReleaseNotes = {
  packId: "fr-official",
  jurisdictionId: "FR",
  version: "2026.06.13",
  fromVersion: "2026.06.12",
  generatedAt: "2026-06-13T04:02:00.000Z",
  totals: { added: 3, updated: 12, removed: 1 },
  sources: [
    {
      sourceId: "dila-legifrance-open-data",
      label: "Légifrance (LEGI)",
      added: 3,
      updated: 12,
      removed: 1,
      highlights: [
        { kind: "code", label: "Code civil", added: 3, updated: 12, removed: 0, items: ["9", "1382"], overflow: 5 },
      ],
    },
  ],
};

beforeEach(() => {
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
  vi.restoreAllMocks();
});

describe("LibraryUpdateBanner", () => {
  it("renders nothing until a new version is signalled", () => {
    setBridge({
      onLibraryNewVersion: vi.fn().mockReturnValue(() => {}),
      getLegalKnowledgeStatus: vi.fn().mockResolvedValue({ dismissedBannerVersion: null }),
    });
    const { container } = render(<LibraryUpdateBanner />);
    expect(container.firstChild).toBeNull();
  });

  it("shows the summary + changelog and persists dismissal", async () => {
    let captured: NewVersionCb | null = null;
    const dismiss = vi.fn().mockResolvedValue({ ok: true });
    setBridge({
      onLibraryNewVersion: vi.fn((cb: NewVersionCb) => {
        captured = cb;
        return () => {};
      }),
      getLegalKnowledgeStatus: vi.fn().mockResolvedValue({ dismissedBannerVersion: null }),
      dismissLibraryBanner: dismiss,
    });

    render(<LibraryUpdateBanner />);
    expect(captured).not.toBeNull();
    captured!({ jurisdictionId: "FR", version: "2026.06.13", releaseNotes: notes });

    expect(await screen.findByText(/Bibliothèque juridique mise à jour/)).not.toBeNull();
    expect(screen.getByText(/v2026\.06\.13/)).not.toBeNull();
    // changelog content is in the DOM (inside <details>), incl. overflow summary.
    expect(screen.getAllByText(/Code civil/).length).toBeGreaterThan(0);
    expect(screen.getByText(/\+5 autres/)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(dismiss).toHaveBeenCalledWith("2026.06.13");
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("does not show a version already dismissed", async () => {
    let captured: NewVersionCb | null = null;
    setBridge({
      onLibraryNewVersion: vi.fn((cb: NewVersionCb) => {
        captured = cb;
        return () => {};
      }),
      getLegalKnowledgeStatus: vi.fn().mockResolvedValue({ dismissedBannerVersion: "2026.06.13" }),
    });

    render(<LibraryUpdateBanner />);
    await waitFor(() => expect(captured).not.toBeNull());
    captured!({ jurisdictionId: "FR", version: "2026.06.13", releaseNotes: notes });

    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });
});
