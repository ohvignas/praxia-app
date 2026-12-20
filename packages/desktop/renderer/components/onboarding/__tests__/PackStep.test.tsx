// Étape « Votre bibliothèque juridique » : trois cartes pays, France seule disponible, chiffres et bases servis par
// `/health` (jamais inventés), volet « Voir les bases » en tableau, compte gratuit verrouillé.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { PackStep } from "../steps/PackStep";
import type { LegalApiHealthResult } from "../../../praxia-bridge.d";
import { RELEVE_PRODUCTION_25_11_2026 } from "../../../apercu/pont-simule";

const ONLINE: LegalApiHealthResult = {
  kind: "ok",
  checkedAt: "2026-11-25T12:00:00.000Z",
  latencyMs: 120,
  health: {
    ok: true,
    phase: "ready",
    baseVersion: "t",
    builtAt: null,
    sourceKind: "praxia-legal-server-index",
    docCount: 1_879_148,
    sources: RELEVE_PRODUCTION_25_11_2026.map((s) => ({ ...s })),
  },
} as LegalApiHealthResult;

const OFFLINE = { kind: "error", error: "offline", checkedAt: "2026-11-25T12:00:00.000Z" } as unknown as LegalApiHealthResult;

function bridge(health: LegalApiHealthResult) {
  const b = {
    getLegalApiHealth: vi.fn(async () => health),
    getLegalKnowledgeStatus: vi.fn(async () => ({ pack: null })),
    checkLegalKnowledgeUpdate: vi.fn(async () => null),
    openPortal: vi.fn(async () => undefined),
  };
  (window as unknown as { praxia: unknown }).praxia = b;
  return b;
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

const step = (props: Partial<React.ComponentProps<typeof PackStep>> = {}) => (
  <PackStep online licenseActivated selected onSelectedChange={vi.fn()} onBackToAccount={vi.fn()} {...props} />
);

describe("PackStep", () => {
  it("compte payant : France disponible et cochée, Canada et États-Unis inactifs et non focalisables", async () => {
    bridge(ONLINE);
    render(step());
    expect(screen.getByTestId("pack-france-toggle").getAttribute("aria-pressed")).toBe("true");
    const unavailable = document.querySelectorAll('[data-pack-country="unavailable"]');
    expect(unavailable).toHaveLength(2);
    unavailable.forEach((el) => expect(el.querySelector("button, [tabindex]")).toBeNull());
    expect((await screen.findByTestId("pack-total-documents")).textContent).toContain("1 879 148");
    expect((screen.getByTestId("pack-last-update")).textContent).toContain("24 novembre 2026");
  });

  it("décocher France prévient le wizard", () => {
    bridge(ONLINE);
    const onFrance = vi.fn();
    render(step({ onFranceSelectedChange: onFrance }));
    fireEvent.click(screen.getByTestId("pack-france-toggle"));
    expect(onFrance).toHaveBeenCalledWith(false);
  });

  it("« Voir les bases » : tableau des 13 bases, « — » sans décompte, Canada et États-Unis repliés en une ligne", async () => {
    bridge(ONLINE);
    render(step());
    await screen.findByTestId("pack-total-documents");
    fireEvent.click(screen.getByTestId("pack-bases-toggle"));
    const list = screen.getByTestId("pack-bases");
    expect(list.getAttribute("data-apercu-defilement")).toBe("bases");
    expect(within(list).getAllByRole("listitem")).toHaveLength(13);
    expect((screen.getByTestId("library-summary")).textContent).toContain("13 bases · 1 879 148 documents");
    const jade = screen.getByTestId("library-row-jade");
    expect(within(jade).getAllByLabelText("décompte indisponible")).toHaveLength(1);
    expect(screen.getByTestId("library-row-bofip").getAttribute("data-freshness")).toBe("stale");
    expect(screen.getByText(/Canada, États-Unis : pas encore disponibles/)).not.toBeNull();
    expect(document.querySelectorAll('[data-pack-country="unavailable"]')).toHaveLength(1);
  });

  it("hors ligne : aucun chiffre, « Liste indisponible hors ligne » et « Réessayer » qui relance la sonde", async () => {
    const b = bridge(OFFLINE);
    render(step());
    expect((await screen.findByTestId("library-unavailable")).textContent).toContain("Liste indisponible hors ligne");
    expect(screen.queryByTestId("pack-total-documents")).toBeNull();
    fireEvent.click(screen.getByTestId("pack-bases-toggle"));
    fireEvent.click(within(screen.getByTestId("pack-bases-offline")).getByRole("button", { name: /Réessayer/ }));
    expect(b.getLegalApiHealth).toHaveBeenCalledTimes(2);
  });

  it("compte gratuit : France verrouillée, encart abonnement vers le portail, pas de case", async () => {
    const b = bridge(ONLINE);
    render(step({ licenseActivated: false }));
    expect(screen.queryByTestId("pack-france-toggle")).toBeNull();
    const box = screen.getByTestId("pack-subscription");
    fireEvent.click(within(box).getByRole("button", { name: /Voir l'abonnement/ }));
    expect(b.openPortal).toHaveBeenCalledWith("/#tarifs");
    expect(document.body.textContent).not.toMatch(/0 o|sans licence/);
  });
});
