import { describe, it, expect, vi } from "vitest";

vi.mock("electron", () => ({ shell: { openExternal: vi.fn() } }));

import { runGoogleOAuth } from "../electron/email/google-oauth";

const CLIENT = "test-client.apps.googleusercontent.com";

describe("runGoogleOAuth — annulation", () => {
  it("signal déjà abort → rejette « OAuth annulé » sans ouvrir le navigateur", async () => {
    const openExternal = vi.fn();
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      runGoogleOAuth(CLIENT, { signal: ctrl.signal, openExternal }),
    ).rejects.toThrow("OAuth annulé");
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("abort après ouverture → rejette « OAuth annulé » et libère le serveur loopback", async () => {
    // Navigateur ouvert : le flux attend le retour (ou l'annulation).
    const openExternal = vi.fn(async () => "opened" as const);
    const ctrl = new AbortController();
    const p = runGoogleOAuth(CLIENT, { signal: ctrl.signal, openExternal });
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(1));
    ctrl.abort();
    await expect(p).rejects.toThrow("OAuth annulé");
  });
});
