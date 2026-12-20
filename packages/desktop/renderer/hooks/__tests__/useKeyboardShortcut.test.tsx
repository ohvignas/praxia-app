import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import { useKeyboardShortcut, type ShortcutBinding } from "../useKeyboardShortcut";

/** Minimal harness that calls the hook with the given bindings. */
function TestHarness({ bindings }: { bindings: readonly ShortcutBinding[] }) {
  useKeyboardShortcut(bindings);
  return null;
}

function fireKey(
  key: string,
  opts: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; target?: EventTarget } = {},
) {
  const ev = new KeyboardEvent("keydown", {
    key,
    metaKey: opts.metaKey ?? false,
    ctrlKey: opts.ctrlKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    bubbles: true,
  });
  // Override target if needed (for editable-element tests)
  if (opts.target) {
    Object.defineProperty(ev, "target", { value: opts.target, configurable: true });
  }
  window.dispatchEvent(ev);
  return ev;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useKeyboardShortcut", () => {
  it("calls handler when Ctrl+K is dispatched (non-Mac path)", () => {
    const handler = vi.fn();
    const bindings: ShortcutBinding[] = [{ key: "k", meta: true, handler }];
    render(<TestHarness bindings={bindings} />);

    act(() => { fireKey("k", { ctrlKey: true }); });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does NOT call handler when K is pressed without modifier", () => {
    const handler = vi.fn();
    const bindings: ShortcutBinding[] = [{ key: "k", meta: true, handler }];
    render(<TestHarness bindings={bindings} />);

    act(() => { fireKey("k"); });
    expect(handler).not.toHaveBeenCalled();
  });

  it("ignores binding when focus is in an input element (default ignoreInEditable=true)", () => {
    const handler = vi.fn();
    const bindings: ShortcutBinding[] = [{ key: "k", meta: true, handler }];
    render(<TestHarness bindings={bindings} />);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    act(() => { fireKey("k", { ctrlKey: true, target: input }); });
    expect(handler).not.toHaveBeenCalled();

    document.body.removeChild(input);
  });

  it("calls handler even in an input when ignoreInEditable=false", () => {
    const handler = vi.fn();
    const bindings: ShortcutBinding[] = [{ key: "k", meta: true, ignoreInEditable: false, handler }];
    render(<TestHarness bindings={bindings} />);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    act(() => { fireKey("k", { ctrlKey: true, target: input }); });
    expect(handler).toHaveBeenCalledTimes(1);

    document.body.removeChild(input);
  });

  it("calls Escape handler regardless of focus (ignoreInEditable=false)", () => {
    const handler = vi.fn();
    const bindings: ShortcutBinding[] = [{ key: "Escape", ignoreInEditable: false, handler }];
    render(<TestHarness bindings={bindings} />);

    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();

    act(() => { fireKey("Escape", { target: textarea }); });
    expect(handler).toHaveBeenCalledTimes(1);

    document.body.removeChild(textarea);
  });
});
