import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { SettingsLayout } from "../SettingsLayout";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import type {
  StorageInfo,
  PraxiaBridge,
} from "../../praxia-bridge.d";

// Profil/Cabinet lisent le serveur local via apiFetch. En test (pas de backend),
// on mocke les clients pour un rendu déterministe — données vides, jamais fabriquées.
vi.mock("@/lib/api/profile", () => ({
  getProfile: () =>
    Promise.resolve({ display_name: "", barreau: "", toque: "", specialties: [], phone: "", email: "", updated_at: null }),
  updateProfile: (input: unknown) => Promise.resolve({ ...(input as object), updated_at: "x" }),
}));
vi.mock("@/lib/api/cabinet", () => ({
  getCabinet: () => Promise.resolve({ id: "cab-1", name: "", jurisdiction_id: null, created_at: "x" }),
  updateCabinet: (input: unknown) => Promise.resolve({ id: "cab-1", ...(input as object), created_at: "x" }),
}));

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/settings" element={<Navigate to="/settings/profile" replace />} />
          <Route path="/settings/:section" element={<SettingsLayout />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

// Alias kept for the dark-mode test below.
const renderAtWithTheme = renderAt;

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  delete (window as { praxia?: PraxiaBridge }).praxia;
  vi.restoreAllMocks();
});

describe("SettingsLayout", () => {
  it("renders the rail header 'Réglages' on /settings/profile", () => {
    const { getAllByText } = renderAt("/settings/profile");
    expect(getAllByText("Réglages").length).toBeGreaterThan(0);
  });

  it("renders the section meta description on /settings/profile", () => {
    const { getAllByText } = renderAt("/settings/profile");
    expect(
      getAllByText(
        "Vos informations d'avocat, visibles sur les conclusions, mémoires et signatures de courriers.",
      ).length,
    ).toBeGreaterThan(0);
  });

  // ── Wired sections (real data via server/bridge, honest fallbacks) ──
  it("at /settings/profile: renders the editable identity form (seeded empty, no fabricated identity)", async () => {
    const { findByText, queryByText } = renderAt("/settings/profile");
    await findByText("Identité d'avocat");
    // Seeded from the (mocked-empty) store — never a hardcoded lawyer name.
    expect(queryByText("Maître Jean Dupont")).toBeNull();
  });

  it("at /settings/model: lists real local models or an honest empty-state (no fake rows)", () => {
    const { queryByText } = renderAt("/settings/model");
    // No backend in test -> fetch fails -> honest empty-state, never fabricated models.
    expect(queryByText("Mistral Small 3")).toBeNull();
    expect(queryByText("Gemma 4 · 26B")).toBeNull();
  });

  it("at /settings/security: shows honest unavailable state without the native bridge (no fabricated sessions)", async () => {
    const { findByText, queryByText } = renderAt("/settings/security");
    await findByText(/Sécurité indisponible/);
    expect(queryByText("MacBook Pro 16'' · M3 Max")).toBeNull();
  });

  it("at /settings/notifs: shows the honest notifications state (no inert toggles)", () => {
    const { getAllByText } = renderAt("/settings/notifs");
    expect(getAllByText(/Aucun réglage de notification/).length).toBeGreaterThan(0);
  });

  it("at /settings/cabinet: renders the editable cabinet form (no fabricated SIRET)", async () => {
    const { findByText, queryByText } = renderAt("/settings/cabinet");
    await findByText("Informations du cabinet");
    expect(queryByText("824 117 543 00012")).toBeNull();
  });

  it("at /settings/members: shows the real members UI (invite form) and no fabricated colleagues", () => {
    const { getAllByText, queryByText } = renderAt("/settings/members");
    // Real members section: an invite control, no scripted colleague names.
    expect(getAllByText("Inviter le membre").length).toBeGreaterThan(0);
    expect(queryByText("Hélène Vasseur")).toBeNull();
  });

  it("at /settings/billing: shows honest unavailable state without the native bridge (no fabricated invoices)", async () => {
    const { findByText, queryByText } = renderAt("/settings/billing");
    await findByText(/Abonnement indisponible/);
    expect(queryByText("INV-2026-05")).toBeNull();
  });

  it("at /settings/billing: shows the plan tier and hides upgrade CTA when premium", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: true, status: "active", seat: 1, offlineGrace: false, updatesAllowed: true, tier: "premium" }),
      getAccountIdentity: () => Promise.resolve({ email: "me@x.fr", seat: 1, status: "active" }),
    };
    const { findByText, queryByText } = renderAt("/settings/billing");
    await findByText("Premium");
    // usePremium + BillingSection resolve getLicenseStatus on independent async
    // ticks, so the CTA can linger one render past the badge under CI timing.
    // waitFor retries until the premium state settles and the CTA is removed.
    await waitFor(() => expect(queryByText(/Passer à Premium/)).toBeNull());
  });

  it("at /settings/billing: shows the upgrade CTA when standard", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: true, status: "active", seat: 1, offlineGrace: false, updatesAllowed: true, tier: "standard" }),
      getAccountIdentity: () => Promise.resolve({ email: "me@x.fr", seat: 1, status: "active" }),
    };
    const { findAllByText } = renderAt("/settings/billing");
    expect((await findAllByText(/Passer à Premium/)).length).toBeGreaterThan(0);
  });

  it("at /settings/connected: shows the real connected-accounts UI, no planned integrations announced « bientôt »", () => {
    const { getAllByText, queryByText } = renderAt("/settings/connected");
    // Real connected-accounts (email) section is primary; Microsoft 365 is now real
    // via the connect dialog, so it is NOT listed as a fabricated placeholder.
    expect(getAllByText("Comptes connectés").length).toBeGreaterThan(0);
    expect(queryByText("Microsoft 365")).toBeNull();
    // Les intégrations non livrées (RPVA, Légifrance Pro, GED) ne sont plus annoncées.
    expect(queryByText(/Autres intégrations/)).toBeNull();
    expect(queryByText("RPVA")).toBeNull();
    expect(queryByText("Légifrance Pro")).toBeNull();
  });

  // ── /settings/appearance (genuinely wired theme) ──
  it("at /settings/appearance: renders the 'Thème' section heading", () => {
    const { getAllByText } = renderAt("/settings/appearance");
    expect(getAllByText("Thème").length).toBeGreaterThan(0);
  });

  it("at /settings/appearance: renders all 3 theme labels (Clair, Sombre, Système)", () => {
    const { getAllByText } = renderAt("/settings/appearance");
    expect(getAllByText("Clair").length).toBeGreaterThan(0);
    expect(getAllByText("Sombre").length).toBeGreaterThan(0);
    expect(getAllByText("Système").length).toBeGreaterThan(0);
  });

  it("at /settings/appearance: clicking 'Sombre' adds .dark to <html>", () => {
    const { getAllByRole } = renderAtWithTheme("/settings/appearance");
    const sombreBtn = getAllByRole("button", { name: "Thème Sombre" })[0]!;
    fireEvent.click(sombreBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  // ── /settings/shortcuts (real global shortcuts only) ──
  it("at /settings/shortcuts: renders the real ⌘K palette shortcut label", () => {
    const { getAllByText } = renderAt("/settings/shortcuts");
    expect(getAllByText("Ouvrir la palette de commandes").length).toBeGreaterThan(0);
  });

  it("at /settings/shortcuts: does NOT render fabricated shortcuts", () => {
    const { queryByText } = renderAt("/settings/shortcuts");
    expect(queryByText("Surligner la sélection")).toBeNull();
  });

  // ── /settings/advanced (only the wired telemetry row remains) ──
  it("at /settings/advanced: renders the wired telemetry section", () => {
    const { getAllByText } = renderAt("/settings/advanced");
    expect(getAllByText("Télémétrie & diagnostics").length).toBeGreaterThan(0);
  });

  it("at /settings/advanced: removes the fabricated audit-log rows", () => {
    const { queryByText } = renderAt("/settings/advanced");
    expect(queryByText("Audit Loi 25 / RGPD")).toBeNull();
  });

  // ── /settings/storage (wired to window.praxia.getStorageInfo) ──
  it("at /settings/storage: shows real data root + models from the bridge", async () => {
    const info: StorageInfo = {
      configured: true,
      dataRoot: "/Users/test/PraxiaData",
      modelName: "Test-LLM-7B",
      modelSize: "4.1 Go",
      embeddingName: "Test-Embed",
      embeddingSize: "120 Mo",
      requiredSpace: "20 Go",
      usage: {
        totalBytes: 5_400_000_000,
        totalLabel: "5.4 Go",
        modelsBytes: 4_300_000_000,
        modelsLabel: "4.3 Go",
        dataBytes: 1_100_000_000,
        dataLabel: "1.1 Go",
      },
    };
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getStorageInfo: () => Promise.resolve(info),
      chooseStorage: () => Promise.resolve({ configured: false, canceled: true }),
    };
    const { findByText } = renderAt("/settings/storage");
    await findByText("/Users/test/PraxiaData");
    await findByText("Test-LLM-7B");
    await findByText("Test-Embed");
    // Real on-disk usage breakdown is shown.
    await findByText("5.4 Go");
    await findByText("Total Praxia");
  });

  it("at /settings/storage: shows the premium offer + honest desktop note when the bridge is absent (no dead-end)", async () => {
    const { findByText } = renderAt("/settings/storage");
    await findByText("Praxia Premium");
    await findByText(/Mettre à niveau/);
    await findByText(/Disponible dans l'application Praxia installée sur votre Mac/);
  });

  it("at /settings/storage: shows the cloud backup card when premium", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getStorageInfo: () => Promise.resolve({ configured: true, dataRoot: "/d", modelName:"m", modelSize:"1", embeddingName:"e", embeddingSize:"1", requiredSpace:"1", usage: null }),
      getLicenseStatus: () => Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "premium" }),
      getVaultStatus: () => Promise.resolve({ available: true, chunkCount: 2, totalBytes: 1048576, updatedAt: "2026-06-01T10:00:00Z" }),
    };
    const { findByText } = renderAt("/settings/storage");
    await findByText("Sauvegarde cloud chiffrée");
    await findByText(/Sauvegarder maintenant/);
  });

  it("at /settings/storage: cloud backup is gated behind Premium for standard tier", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getStorageInfo: () => Promise.resolve({ configured: true, dataRoot: "/d", modelName:"m", modelSize:"1", embeddingName:"e", embeddingSize:"1", requiredSpace:"1", usage: null }),
      getLicenseStatus: () => Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "standard" }),
      getVaultStatus: () => Promise.resolve({ available: false, reason: "premium_required" }),
    };
    const { findByText, queryByText } = renderAt("/settings/storage");
    await findByText(/Mettre à niveau/);
    await waitFor(() => expect(queryByText(/Sauvegarder maintenant/)).toBeNull());
  });

  // ── /settings/library-settings (bibliothèque en ligne, ADR-033) ──
  it("at /settings/library-settings: online state from legal-api, no install button", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLegalApiHealth: () =>
        Promise.resolve({
          kind: "ok" as const,
          checkedAt: "2026-11-16T10:00:00.000Z",
          health: { ok: true, phase: "ready" as const, baseVersion: "dila-legi-20261108", builtAt: "2026-11-16T04:01:43.813Z", sourceKind: "dila-legi", docCount: 45529, sources: null },
        }),
    };
    const { findByText, queryByText } = renderAt("/settings/library-settings");
    await findByText("Connecté");
    await findByText("France");
    await findByText("dila-legi-20261108");
    expect(queryByText("Installer")).toBeNull();
    expect(queryByText("Vérifier les mises à jour")).toBeNull();
  });

  it("at /settings/library-settings: shows an honest empty-state when the bridge is absent", async () => {
    const { findByText } = renderAt("/settings/library-settings");
    await findByText(/Bibliothèque indisponible/);
  });
});
