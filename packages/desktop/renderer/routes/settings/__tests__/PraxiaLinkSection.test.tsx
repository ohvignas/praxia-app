import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { PraxiaLinkSection } from "../PraxiaLinkSection";
import type { PraxiaLinkInfo, PraxiaBridge } from "@/praxia-bridge.d";

type BridgePartial = Partial<PraxiaBridge>;

const standaloneInfo: PraxiaLinkInfo = {
  role: "standalone",
  unlocked: true,
  connectionStatus: "standalone",
  docsPath: "docs/ops/praxia-link-setup.md",
};

const clientInfo: PraxiaLinkInfo = {
  role: "client",
  unlocked: true,
  connectionStatus: "connected",
  docsPath: "docs/ops/praxia-link-setup.md",
  hostName: "mac-studio.cabinet.ts.net",
  hostUrl: "https://mac-studio.cabinet.ts.net",
  pairedAt: "2026-07-08T10:00:00.000Z",
  preferredChannel: "auto",
};

const hostInfo: PraxiaLinkInfo = {
  role: "host",
  unlocked: true,
  connectionStatus: "host_ready",
  docsPath: "docs/ops/praxia-link-setup.md",
  enabled: true,
  deviceName: "Mac Studio",
  channels: { tailscale: false, lan: true },
  strictApproval: false,
  inviteCode: "AB12CD34",
  inviteExpiresAt: "2026-07-15T10:00:00.000Z",
  lanBindAddress: "192.168.1.42",
  lanPort: 8443,
};

type LinkPartial = Partial<NonNullable<BridgePartial["link"]>>;

function installBridge(link: LinkPartial, getInfo: () => Promise<PraxiaLinkInfo>) {
  (window as unknown as { praxia?: BridgePartial }).praxia = {
    link: {
      getInfo,
      hostEnable: vi.fn(),
      hostDisable: vi.fn(),
      pair: vi.fn(),
      disconnect: vi.fn(),
      testConnection: vi.fn(),
      ...link,
    } as NonNullable<BridgePartial["link"]>,
  };
}

beforeEach(() => {
  delete (window as unknown as { praxia?: BridgePartial }).praxia;
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: BridgePartial }).praxia;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PraxiaLinkSection", () => {
  it("mode autonome → affiche les CTA hôte et client", async () => {
    installBridge({}, vi.fn().mockResolvedValue(standaloneInfo));
    render(<PraxiaLinkSection />);

    await waitFor(() => expect(screen.getByTestId("link-become-host")).toBeTruthy());
    expect(screen.getByTestId("link-connect-client")).toBeTruthy();
    expect(screen.getByText(/Devenir hôte/i)).toBeTruthy();
  });

  it("Devenir hôte → affiche le formulaire LAN et le bouton Activer l'hôte", async () => {
    installBridge(
      {},
      vi.fn().mockResolvedValue({ ...standaloneInfo, lanBindAddress: "192.168.1.42", lanPort: 8443 }),
    );
    render(<PraxiaLinkSection />);

    await waitFor(() => expect(screen.getByTestId("link-become-host")).toBeTruthy());
    fireEvent.click(screen.getByTestId("link-become-host"));

    expect(screen.getByTestId("link-host-enable")).toBeTruthy();
    expect(screen.getByLabelText(/Adresse IP locale/i)).toBeTruthy();
    expect(screen.getByDisplayValue("192.168.1.42")).toBeTruthy();
    // L'accès distant n'est pas livré : il n'est plus annoncé « Bientôt ».
    expect(screen.queryByText(/Accès distant/i)).toBeNull();
    expect(screen.queryByText(/Bientôt/i)).toBeNull();
  });

  it("Se connecter → affiche le formulaire d'appairage", async () => {
    installBridge({}, vi.fn().mockResolvedValue(standaloneInfo));
    render(<PraxiaLinkSection />);

    await waitFor(() => expect(screen.getByTestId("link-connect-client")).toBeTruthy());
    fireEvent.click(screen.getByTestId("link-connect-client"));

    expect(screen.getByTestId("link-client-connect-form")).toBeTruthy();
    expect(screen.getByLabelText(/URL hôte/i)).toBeTruthy();
    expect(screen.getByLabelText(/Code d'appairage/i)).toBeTruthy();
  });

  it("appairage client → pair appelé avec hostUrl et inviteCode", async () => {
    const pair = vi.fn().mockResolvedValue({ ok: true, info: clientInfo });
    const getInfo = vi
      .fn()
      .mockResolvedValueOnce(standaloneInfo)
      .mockResolvedValue(clientInfo);
    installBridge({ pair, getInfo }, getInfo);

    render(<PraxiaLinkSection />);
    await waitFor(() => expect(screen.getByTestId("link-connect-client")).toBeTruthy());
    fireEvent.click(screen.getByTestId("link-connect-client"));

    fireEvent.change(screen.getByLabelText(/URL hôte/i), {
      target: { value: "https://host.example.ts.net" },
    });
    fireEvent.change(screen.getByLabelText(/Code d'appairage/i), {
      target: { value: "AB12CD34.Ab-_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" },
    });
    fireEvent.click(screen.getByTestId("link-pair-submit"));

    await waitFor(() =>
      expect(pair).toHaveBeenCalledWith({
        hostUrl: "https://host.example.ts.net",
        inviteCode: "AB12CD34.Ab-_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
      }),
    );
  });

  it("vue client → test connexion et déconnecter", async () => {
    const testConnection = vi.fn().mockResolvedValue({ ok: true });
    const disconnect = vi.fn().mockResolvedValue({ ok: true, info: standaloneInfo });
    installBridge(
      { testConnection, disconnect },
      vi.fn().mockResolvedValue(clientInfo),
    );

    render(<PraxiaLinkSection />);
    await waitFor(() => expect(screen.getByTestId("link-test-connection")).toBeTruthy());

    fireEvent.click(screen.getByTestId("link-test-connection"));
    await waitFor(() => expect(testConnection).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId("link-disconnect"));
    await waitFor(() => expect(disconnect).toHaveBeenCalledTimes(1));
  });

  it("vue hôte active → liste invitation et postes", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const href = typeof input === "string" ? input : input.toString();
      if (href.includes("/devices")) {
        return {
          ok: true,
          json: async () => ({
            devices: [
              {
                id: "dev-1",
                device_id: "device-a",
                device_label: "MacBook Pro",
                license_sub: "sub_1",
                license_seat: 2,
                status: "active",
                paired_at: "2026-07-08T10:00:00.000Z",
                last_seen_at: null,
                revoked_at: null,
              },
            ],
          }),
        } as Response;
      }
      if (href.includes("/audit")) {
        return {
          ok: true,
          json: async () => ({
            entries: [
              {
                id: 1,
                event_type: "pair_approved",
                device_id: "device-a",
                detail: null,
                created_at: "2026-07-08T10:00:00.000Z",
              },
            ],
          }),
        } as Response;
      }
      throw new Error(`unexpected fetch: ${href}`);
    });

    installBridge({}, vi.fn().mockResolvedValue(hostInfo));
    render(<PraxiaLinkSection />);

    await waitFor(() => expect(screen.getByText("AB12CD34")).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("link-device-dev-1")).toBeTruthy());
    expect(screen.getByText(/MacBook Pro/i)).toBeTruthy();
    expect(screen.queryByText(/Bientôt/i)).toBeNull();
    expect(screen.queryByText(/Tailscale/i)).toBeNull();
  });

  it("vue hôte avec empreinte LAN → affiche l'invitation code + empreinte", async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const href = typeof input === "string" ? input : input.toString();
      if (href.includes("/devices")) return { ok: true, json: async () => ({ devices: [] }) } as Response;
      if (href.includes("/audit")) return { ok: true, json: async () => ({ entries: [] }) } as Response;
      throw new Error(`unexpected fetch: ${href}`);
    });
    const invitation = `AB12CD34.${"Ab-_" + "x".repeat(39)}`;
    installBridge({}, vi.fn().mockResolvedValue({ ...hostInfo, invitation }));
    render(<PraxiaLinkSection />);

    await waitFor(() => expect(screen.getByText(invitation)).toBeTruthy());
    expect(screen.getByText(/Code d'invitation avec empreinte/i)).toBeTruthy();
  });

  it("sans bridge → message indisponible", async () => {
    render(<PraxiaLinkSection />);
    await waitFor(() =>
      expect(screen.getByText(/n'est disponible que dans l'application de bureau/i)).toBeTruthy(),
    );
  });
});
