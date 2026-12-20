import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { PerformanceHealthBadge } from "../PerformanceHealthBadge";
import type { PerformanceState, PerfDetail } from "@/praxia-bridge";

interface BridgeMock {
  state: PerformanceState | null;
  detail?: PerfDetail;
  quitApp?: (name: string) => Promise<{ ok: boolean; cancelled?: boolean }>;
}

function setBridge({ state, detail, quitApp }: BridgeMock) {
  (window as unknown as { praxia?: unknown }).praxia = {
    onPerformanceState: (cb: (s: PerformanceState) => void) => {
      if (state) queueMicrotask(() => cb(state));
      return () => {};
    },
    getPerfDetail: detail ? () => Promise.resolve(detail) : undefined,
    quitApp,
  };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
  vi.restoreAllMocks();
});

const base = { contextLength: 8192, reason: "", advices: [], otherAppsBytes: 0 };

describe("PerformanceHealthBadge", () => {
  it("rien tant qu'aucun état", () => {
    setBridge({ state: null });
    const { container } = render(<PerformanceHealthBadge />);
    expect(container.querySelector("[data-perf-level]")).toBeNull();
  });

  it("optimal → data-perf-level optimal", async () => {
    setBridge({ state: { level: "optimal", ...base } });
    render(<PerformanceHealthBadge />);
    await waitFor(() =>
      expect(screen.getByTestId("perf-badge").getAttribute("data-perf-level")).toBe("optimal"),
    );
  });

  it("bride → clic ouvre le panneau avec le conseil", async () => {
    setBridge({
      state: { level: "bride", ...base, reason: "Mémoire saturée", advices: ["Fermez des applications."] },
    });
    render(<PerformanceHealthBadge />);
    const b = await screen.findByTestId("perf-badge");
    expect(b.getAttribute("data-perf-level")).toBe("bride");
    fireEvent.click(b);
    await waitFor(() => expect(screen.getByText("Fermez des applications.")).toBeTruthy());
  });

  it("panneau ouvert → liste les apps gourmandes + bouton Fermer appelle quitApp", async () => {
    const quitApp = vi.fn(() => Promise.resolve({ ok: true }));
    setBridge({
      state: { level: "tendu", ...base },
      detail: {
        usedBytes: 12 * 1024 ** 3,
        totalBytes: 16 * 1024 ** 3,
        swapUsedBytes: 0,
        topApps: [{ name: "Google Chrome", pid: 100, rssBytes: 3 * 1024 ** 3 }],
      },
      quitApp,
    });
    render(<PerformanceHealthBadge />);
    fireEvent.click(await screen.findByTestId("perf-badge"));
    const closeBtn = await screen.findByRole("button", { name: "Fermer" });
    expect(screen.getByText("Google Chrome")).toBeTruthy();
    fireEvent.click(closeBtn);
    await waitFor(() => expect(quitApp).toHaveBeenCalledWith("Google Chrome"));
  });
});
