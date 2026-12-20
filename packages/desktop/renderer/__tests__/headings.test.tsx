import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import type { UseProfileResult } from "@/hooks/useProfile";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import * as mailApi from "@/lib/api/mail";

// Données vides et réseau coupé : on teste la structure des titres, pas le contenu.
vi.mock("@/hooks/useProfile", () => ({
  useProfile: (): UseProfileResult => ({ data: null, loading: false, error: null, reload: () => {} }),
}));
vi.mock("@/lib/api/score", () => ({ getScore: () => Promise.reject(new TypeError("Failed to fetch")) }));
vi.mock("@/lib/api/cases", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/cases")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  listCases: () => Promise.reject(new TypeError("Failed to fetch")),
}));
vi.mock("@/lib/api/profile", () => ({
  getProfile: () =>
    Promise.resolve({ display_name: "", barreau: "", toque: "", specialties: [], phone: "", email: "", updated_at: null }),
  updateProfile: (input: unknown) => Promise.resolve({ ...(input as object), updated_at: "x" }),
}));
vi.mock("@/lib/api/cabinet", () => ({
  getCabinet: () => Promise.resolve({ id: "cab-1", name: "", jurisdiction_id: null, created_at: "x" }),
  updateCabinet: (input: unknown) => Promise.resolve({ id: "cab-1", ...(input as object), created_at: "x" }),
}));
vi.mock("@/hooks/useDownloadProgress", () => ({
  useDownloadProgress: () => ({ model: null, pack: null, packReady: false, packError: null, dismissPackError: () => {}, active: false }),
  formatEta: (s: number) => `~${Math.round(s)} s`,
}));
vi.mock("@/components/library/LibrarySearchTab", () => ({ LibrarySearchTab: () => null }));
vi.mock("@/components/library/LibraryBrowseTab", () => ({ LibraryBrowseTab: () => null }));
vi.mock("@/components/library/LibraryAssistantTab", () => ({ LibraryAssistantTab: () => null }));

import { DashboardRoute } from "@/routes/DashboardRoute";
import { SettingsLayout } from "@/routes/SettingsLayout";
import { LibraryRoute } from "@/routes/LibraryRoute";
import { InboxRoute } from "@/routes/InboxRoute";
import { TeamRoute } from "@/routes/TeamRoute";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function headingLevels(container: HTMLElement): number[] {
  return Array.from(container.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((h) => Number(h.tagName[1]));
}

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/dashboard" element={<DashboardRoute />} />
          <Route path="/settings" element={<Navigate to="/settings/model" replace />} />
          <Route path="/settings/:section" element={<SettingsLayout />} />
          <Route path="/library" element={<LibraryRoute />} />
          <Route path="/messages" element={<InboxRoute />} />
          <Route path="/team" element={<TeamRoute />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe("hiérarchie des titres", () => {
  it.each(["/dashboard", "/settings/model", "/library", "/messages", "/team"])(
    "%s : un seul H1, aucun saut de niveau",
    async (path) => {
      vi.spyOn(mailApi, "listMailAccounts").mockResolvedValue({ data: [] });
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ data: [], packs: [] }), { status: 200, headers: { "Content-Type": "application/json" } }),
      );
      const { container } = renderAt(path);
      await waitFor(() => expect(screen.queryByText("Chargement…")).toBeNull());
      const levels = headingLevels(container);
      expect(levels.filter((l) => l === 1)).toHaveLength(1);
      levels.forEach((l, i) => {
        if (i > 0) expect(l).toBeLessThanOrEqual(levels[i - 1]! + 1);
      });
    },
  );
});
