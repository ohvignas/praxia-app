import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { exitWhenParentDisconnects, type ParentChannel } from "../src/exit-on-parent-disconnect.js";

function fakeProcess(props: { connected: boolean; send?: unknown }): ParentChannel & EventEmitter {
  return Object.assign(new EventEmitter(), props) as unknown as ParentChannel & EventEmitter;
}

describe("exitWhenParentDisconnects (#494)", () => {
  it("avec un canal IPC ouvert, la fermeture du canal fait sortir le backend avec le code 0", () => {
    const proc = fakeProcess({ connected: true, send: () => true });
    const exit = vi.fn();
    expect(exitWhenParentDisconnects(proc, exit)).toBe(true);
    expect(exit).not.toHaveBeenCalled();
    proc.emit("disconnect");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("sans canal IPC (banc, développement), rien n'est enregistré", () => {
    const proc = fakeProcess({ connected: false });
    const once = vi.spyOn(proc, "once");
    const exit = vi.fn();
    expect(exitWhenParentDisconnects(proc, exit)).toBe(false);
    expect(once).not.toHaveBeenCalled();
    proc.emit("disconnect");
    expect(exit).not.toHaveBeenCalled();
  });

  it("deux fermetures de suite : une seule sortie", () => {
    const proc = fakeProcess({ connected: true, send: () => true });
    const exit = vi.fn();
    exitWhenParentDisconnects(proc, exit);
    proc.emit("disconnect");
    proc.emit("disconnect");
    expect(exit).toHaveBeenCalledTimes(1);
  });
});
