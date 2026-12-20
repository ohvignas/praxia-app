import { useEffect } from "react";

export interface ShortcutBinding {
  /** The non-modifier key, e.g. "k", "l", "n", "/", "Escape". Case-insensitive. */
  key: string;
  /** True = require Cmd (Mac) or Ctrl (others). Default false. */
  meta?: boolean;
  /** True = require Shift. Default false. */
  shift?: boolean;
  /** Handler. Receives the original event so callers can call preventDefault. */
  handler: (event: KeyboardEvent) => void;
  /** When true, ignores the binding while focus is in an editable element (input/textarea/contenteditable). Default true. */
  ignoreInEditable?: boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target.isContentEditable) return true;
  return false;
}

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

export function useKeyboardShortcut(bindings: readonly ShortcutBinding[]): void {
  useEffect(() => {
    function onKeyDown(ev: KeyboardEvent) {
      for (const b of bindings) {
        if (b.ignoreInEditable !== false && isEditableTarget(ev.target)) continue;
        if (ev.key.toLowerCase() !== b.key.toLowerCase()) continue;
        const metaPressed = isMac ? ev.metaKey : ev.ctrlKey;
        if (!!b.meta !== metaPressed) continue;
        if (!!b.shift !== ev.shiftKey) continue;
        b.handler(ev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bindings]);
}
