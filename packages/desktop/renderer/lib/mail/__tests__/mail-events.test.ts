import { describe, it, expect, vi } from "vitest";
import { onMailChanged, emitMailChanged } from "../mail-events";

describe("mail-events", () => {
  it("notifie les abonnés et permet de se désabonner", () => {
    const fn = vi.fn();
    const off = onMailChanged(fn);
    emitMailChanged();
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    emitMailChanged();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
