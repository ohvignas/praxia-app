import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { NAV_ITEMS } from "@/lib/nav";
import { SETTINGS_NAV, SETTINGS_META } from "@/lib/fixtures/settings";
import { CompactionMarker } from "@/components/assistant-ui/CompactionMarker";
import { InboxRoute } from "@/routes/InboxRoute";
import { SecuritySection } from "@/routes/settings/SecuritySection";
import { BillingSection } from "@/routes/settings/BillingSection";
import { LibrarySettingsSection } from "@/routes/settings/LibrarySettingsSection";
import * as mailApi from "@/lib/api/mail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const AVAILABLE_IN_APP = "Disponible dans l'application Praxia installée sur votre Mac.";

describe("libellés en français simple", () => {
  it("le menu parle d'« Assistants IA »", () => {
    expect(NAV_ITEMS.find((i) => i.id === "team")?.label).toBe("Assistants IA");
  });

  it("réglages : « Abonnement Praxia » et sa description", () => {
    const billing = SETTINGS_NAV.flatMap((g) => g.items).find((i) => i.id === "billing");
    expect(billing?.label).toBe("Abonnement Praxia");
    expect(SETTINGS_META.billing.title).toBe("Abonnement Praxia");
    expect(SETTINGS_META.billing.description).toBe(
      "Votre formule Praxia, les sièges utilisés et vos factures Praxia (pas les honoraires de vos clients).",
    );
  });

  it("marqueur de compaction : phrase exacte", () => {
    render(<CompactionMarker onView={() => {}} />);
    expect(
      screen.getByText("Début de la conversation résumé pour que l'assistant reste rapide"),
    ).toBeTruthy();
  });

  it("messages sans compte : pas d'IMAP, phrase exacte", async () => {
    vi.spyOn(mailApi, "listMailAccounts").mockResolvedValue({ data: [] });
    render(
      <MemoryRouter>
        <InboxRoute />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        screen.getByText(
          "Reliez votre boîte mail (Gmail, Outlook ou celle de votre fournisseur) pour lire et envoyer vos emails depuis Praxia.",
        ),
      ).toBeTruthy(),
    );
  });

  it.each([
    ["Sécurité", SecuritySection],
    ["Abonnement", BillingSection],
    ["Bibliothèque", LibrarySettingsSection],
  ])("%s hors application : « Disponible dans l'application Praxia installée sur votre Mac. »", async (_n, Cmp) => {
    render(
      <MemoryRouter>
        <Cmp />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText(AVAILABLE_IN_APP)).toBeTruthy());
  });
});
