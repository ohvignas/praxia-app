import "@testing-library/jest-dom/vitest";
import { beforeEach, vi } from "vitest";

// --- Hermetic network default (renderer/jsdom only) ---
// Many renderer components/hooks call `apiFetch` on mount (useCases, useModels,
// useProfile, useMembers, useMailAccounts, useDashboardData…). With no backend in
// test, an un-stubbed mount fires a REAL fetch("http://localhost:3001/…") that
// races the test runner: when :3001 is down it surfaces as a late ECONNREFUSED
// rejection (flaky exit 1); if another worktree's backend answers on :3001 it
// returns real data (non-deterministic). A test forgetting to stub fetch should
// NOT be able to escape to the network.
//
// So every jsdom test starts from a backend-down default: fetch rejects with the
// exact error the suite already uses for "backend unreachable"
// (TypeError("Failed to fetch")), which every hook handles as an honest
// empty/error state. Tests that need a specific response self-stub fetch in their
// own beforeEach/body — those run AFTER this hook, so they take precedence, and
// their afterEach `restoreAllMocks` reverts to this default, never to real undici.
// Gated on `window` so the node-env tests under tests/** are untouched.
if (typeof window !== "undefined") {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    // The backend-down default makes every mounted hook log its honest
    // "fetch failed (backend unreachable)" warning. That is expected, deterministic
    // noise (no real socket is opened) — silence it so the run output stays clean.
    // Tests that re-spy console (e.g. the security "never logs the secret" tests)
    // run after this and override it; restoreAllMocks reverts both.
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
}

// --- jsdom shims for @xyflow/react (React Flow v12) ---
// React Flow measures the DOM and drives a d3-zoom viewport on mount; jsdom lacks
// the APIs it relies on, which makes <ReactFlow> hang/throw. These minimal stubs
// (the documented React Flow testing set) let the component mount in jsdom.

class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = global.ResizeObserver || ResizeObserver;

// d3-zoom (React Flow's pan/zoom) reads DOMMatrixReadOnly; jsdom has none → infinite init loop.
if (typeof global.DOMMatrixReadOnly === "undefined") {
  class DOMMatrixReadOnly {
    m22 = 1;
    constructor(transform?: string) {
      const scale = transform?.match(/scale\(([1-9.]+)\)/)?.[1];
      this.m22 = scale === undefined ? 1 : +scale;
    }
  }
  // @ts-expect-error jsdom lacks DOMMatrixReadOnly
  global.DOMMatrixReadOnly = DOMMatrixReadOnly;
}

// React Flow needs non-zero element geometry; jsdom returns zeros and never resolves measurement.
// Guarded on HTMLElement existing: this shared setup also runs in the node env (tests/**), where
// HTMLElement/SVGElement are undefined and touching them would throw.
if (typeof HTMLElement !== "undefined") {
  Object.defineProperties(HTMLElement.prototype, {
    offsetHeight: { configurable: true, get(this: HTMLElement) { return parseFloat(this.style.height) || 1; } },
    offsetWidth: { configurable: true, get(this: HTMLElement) { return parseFloat(this.style.width) || 1; } },
  });
}
if (typeof SVGElement !== "undefined" && typeof (SVGElement.prototype as { getBBox?: unknown }).getBBox === "undefined") {
  // @ts-expect-error jsdom lacks SVGElement.getBBox
  SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 0, height: 0 });
}
