import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { UsageModeStep } from "../steps/UsageModeStep";
import type { PraxiaBridge } from "../../../praxia-bridge.d";

type BridgePartial = Partial<PraxiaBridge>;

function installBridge(bridge: BridgePartial) {
  (window as unknown as { praxia?: BridgePartial }).praxia = bridge;
}

beforeEach(() => {
  delete (window as unknown as { praxia?: BridgePartial }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: BridgePartial }).praxia;
  vi.restoreAllMocks();
});

describe("UsageModeStep", () => {
  it("affiche les deux modes : Sur ce Mac et Connecté au cabinet", () => {
    installBridge({});
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={vi.fn()} />);

    expect(screen.getByTestId("usage-mode-standalone")).not.toBeNull();
    expect(screen.getByTestId("usage-mode-client")).not.toBeNull();
    expect(screen.getByText("Sur ce Mac")).not.toBeNull();
    expect(screen.getByText("Connecté au cabinet")).not.toBeNull();
  });

  it("mode autonome → Continuer appelle onStandalone", () => {
    installBridge({});
    const onStandalone = vi.fn();
    render(<UsageModeStep onStandalone={onStandalone} onClientPaired={vi.fn()} />);

    fireEvent.click(screen.getByTestId("usage-mode-standalone"));
    fireEvent.click(screen.getByTestId("usage-standalone-continue"));

    expect(onStandalone).toHaveBeenCalledTimes(1);
  });

  it("mode client → affiche URL hôte et code d'appairage", () => {
    installBridge({});
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={vi.fn()} />);

    fireEvent.click(screen.getByTestId("usage-mode-client"));

    expect(screen.getByLabelText(/Adresse du poste principal/i)).not.toBeNull();
    expect(screen.getByLabelText(/Code d'appairage/i)).not.toBeNull();
    expect(screen.getByTestId("usage-test-connection")).not.toBeNull();
  });

  it("test connexion → link.pair appelé → succès appelle onClientPaired", async () => {
    const pair = vi.fn().mockResolvedValue({
      ok: true,
      info: { role: "client", unlocked: true, connectionStatus: "connected", docsPath: "" },
    });
    installBridge({ link: { pair } as unknown as NonNullable<BridgePartial["link"]> });
    const onClientPaired = vi.fn();
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={onClientPaired} />);

    fireEvent.click(screen.getByTestId("usage-mode-client"));
    fireEvent.change(screen.getByLabelText(/Adresse du poste principal/i), {
      target: { value: "https://mac-studio.example.ts.net" },
    });
    fireEvent.change(screen.getByLabelText(/Code d'appairage/i), {
      target: { value: " AB12CD34.Ab-_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx " },
    });
    fireEvent.click(screen.getByTestId("usage-test-connection"));

    await waitFor(() => expect(pair).toHaveBeenCalledTimes(1));
    // L'empreinte est sensible à la casse : transmise telle quelle (sans espaces).
    expect(pair).toHaveBeenCalledWith({
      hostUrl: "https://mac-studio.example.ts.net",
      inviteCode: "AB12CD34.Ab-_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    });
    await waitFor(() => expect(onClientPaired).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("usage-pair-success")).not.toBeNull();
  });

  it("échec appairage → message d'erreur en français", async () => {
    const pair = vi.fn().mockResolvedValue({ ok: false, reason: "invalid_invite" });
    installBridge({ link: { pair } as unknown as NonNullable<BridgePartial["link"]> });
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={vi.fn()} />);

    fireEvent.click(screen.getByTestId("usage-mode-client"));
    fireEvent.change(screen.getByLabelText(/Adresse du poste principal/i), {
      target: { value: "https://host.example.ts.net" },
    });
    fireEvent.change(screen.getByLabelText(/Code d'appairage/i), {
      target: { value: "ZZZZZZZZ" },
    });
    fireEvent.click(screen.getByTestId("usage-test-connection"));

    await waitFor(() =>
      expect(screen.getByText(/Code d'invitation invalide ou expiré/i)).not.toBeNull(),
    );
  });

  it("empreinte différente → refus explicite", async () => {
    const pair = vi.fn().mockResolvedValue({ ok: false, reason: "cert_pin_mismatch" });
    installBridge({ link: { pair } as unknown as NonNullable<BridgePartial["link"]> });
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={vi.fn()} />);

    fireEvent.click(screen.getByTestId("usage-mode-client"));
    fireEvent.change(screen.getByLabelText(/Adresse du poste principal/i), {
      target: { value: "https://192.168.1.42:8443" },
    });
    fireEvent.change(screen.getByLabelText(/Code d'appairage/i), {
      target: { value: "AB12CD34.PIN" },
    });
    fireEvent.click(screen.getByTestId("usage-test-connection"));

    await waitFor(() =>
      expect(
        screen.getByText("Le poste principal ne correspond pas à l'invitation : connexion refusée."),
      ).not.toBeNull(),
    );
  });

  it("ancien code sans empreinte → demande de régénérer l'invitation", async () => {
    const pair = vi.fn().mockResolvedValue({ ok: false, reason: "invite_missing_fingerprint" });
    installBridge({ link: { pair } as unknown as NonNullable<BridgePartial["link"]> });
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={vi.fn()} />);

    fireEvent.click(screen.getByTestId("usage-mode-client"));
    fireEvent.change(screen.getByLabelText(/Adresse du poste principal/i), {
      target: { value: "https://192.168.1.42:8443" },
    });
    fireEvent.change(screen.getByLabelText(/Code d'appairage/i), {
      target: { value: "AB12CD34" },
    });
    fireEvent.click(screen.getByTestId("usage-test-connection"));

    await waitFor(() => expect(screen.getByText(/Créez une nouvelle invitation/i)).not.toBeNull());
  });

  it("sans bridge link → message réseau", async () => {
    installBridge({});
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={vi.fn()} />);

    fireEvent.click(screen.getByTestId("usage-mode-client"));
    fireEvent.change(screen.getByLabelText(/Adresse du poste principal/i), {
      target: { value: "https://host.example.ts.net" },
    });
    fireEvent.change(screen.getByLabelText(/Code d'appairage/i), {
      target: { value: "AB12CD34" },
    });
    fireEvent.click(screen.getByTestId("usage-test-connection"));

    await waitFor(() =>
      expect(screen.getByText(/Connexion impossible/i)).not.toBeNull(),
    );
  });
});
