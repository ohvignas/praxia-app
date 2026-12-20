import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CharterStep } from "../steps/CharterStep";
import {
  CHARTER_DATE,
  CHARTER_SECTIONS,
  CHARTER_VERSION,
  charterAcceptance,
  charterAcceptanceIsCurrent,
  charterCanonicalText,
  charterTextSha256,
  formatCharterDate,
  type CharterAcceptance,
} from "../charter-content";
import { readCharterToEnd } from "./charter-test-helpers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NOW = new Date("2026-11-25T09:30:00Z");

describe("acceptation en cours de validité", () => {
  it("vaut seulement pour la version ET le texte actuels : sinon l'étape charte revient", async () => {
    const sha = await charterTextSha256();
    const current: CharterAcceptance = { name: "Jeanne Dupont", acceptedAt: NOW.toISOString(), version: CHARTER_VERSION, textSha256: sha };
    expect(charterAcceptanceIsCurrent(current, sha)).toBe(true);
    expect(charterAcceptanceIsCurrent({ ...current, version: "0.9" }, sha)).toBe(false);
    expect(charterAcceptanceIsCurrent({ ...current, textSha256: "b".repeat(64) }, sha)).toBe(false);
    expect(charterAcceptanceIsCurrent(null, sha)).toBe(false);
  });
});

describe("date de l'acceptation", () => {
  it("s'écrit « JJ/MM/AAAA à HH h MM »", () => {
    expect(formatCharterDate(NOW.toISOString())).toMatch(/^25\/11\/2026 à \d{2} h \d{2}$/);
  });
});

describe("texte de la charte", () => {
  it("porte une version et une date", () => {
    expect(CHARTER_VERSION).toBe("1.0");
    expect(CHARTER_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("garde les dix sections, inchangées, et un texte canonique stable", () => {
    expect(CHARTER_SECTIONS).toHaveLength(10);
    expect(CHARTER_SECTIONS[0]?.title).toBe("1. Objet et nature de l'outil");
    expect(charterCanonicalText()).toContain(CHARTER_SECTIONS[9]!.body);
    expect(charterCanonicalText()).toBe(charterCanonicalText());
  });

  it("acceptation horodatée : nom, horodatage ISO, version et sha256 du texte", async () => {
    const a = await charterAcceptance({ name: "  Maître Jeanne Dupont ", now: NOW });
    expect(a).toEqual({
      name: "Maître Jeanne Dupont",
      acceptedAt: "2026-11-25T09:30:00.000Z",
      version: CHARTER_VERSION,
      textSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    const bytes = new TextEncoder().encode(charterCanonicalText());
    const digest = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
    expect(a.textSha256).toBe(digest);
  });
});

describe("CharterStep", () => {
  const ACCEPTED: CharterAcceptance = { name: "Jeanne Dupont", acceptedAt: NOW.toISOString(), version: CHARTER_VERSION, textSha256: "a".repeat(64) };

  function setup(
    acceptance: CharterAcceptance | null = null,
    onSaveCopy?: () => Promise<{ saved: boolean; path?: string; reason?: "not_accepted" }>,
  ) {
    const onAccept = vi.fn();
    const onCancel = vi.fn();
    const view = render(
      <CharterStep acceptance={acceptance} onAccept={onAccept} onCancel={onCancel} onSaveCopy={onSaveCopy} now={() => NOW} />,
    );
    return { onAccept, onCancel, ...view };
  }
  const viewer = () => screen.getByTestId("charter-viewer");
  const cartouche = () => screen.getByTestId("charter-cartouche");
  const approve = () => screen.getByRole("button", { name: /Approuver la charte/ });

  it("visionneuse : le document complet, paginé, dans la seule zone qui défile (exception nommée)", () => {
    setup();
    expect(viewer().getAttribute("data-apercu-defilement")).toBe("charte");
    for (const s of CHARTER_SECTIONS) expect(viewer().textContent).toContain(s.body);
    const pages = viewer().querySelectorAll("[data-charter-page]");
    expect(pages.length).toBeGreaterThan(1);
    expect(screen.getByText(`Page 1 sur ${pages.length}`)).not.toBeNull();
  });

  it("le cartouche est SUR la dernière feuille : « Lu et approuvé », nom saisi dans le cartouche, date du jour", () => {
    setup();
    const pages = viewer().querySelectorAll("[data-charter-page]");
    const last = pages[pages.length - 1] as HTMLElement;
    expect(last.contains(cartouche())).toBe(true);
    expect(within(cartouche()).getByText("Lu et approuvé")).not.toBeNull();
    expect(cartouche().contains(screen.getByLabelText(/Nom et prénom/))).toBe(true);
    expect(cartouche().textContent).toContain("25/11/2026");
  });

  it("sous la visionneuse, seulement l'indicateur de page et « Aller à la signature »", () => {
    setup();
    const nav = screen.getByTestId("charter-nav");
    expect(nav.children).toHaveLength(2);
    expect(within(nav).getByText(/^Page 1 sur \d+$/)).not.toBeNull();
    expect(within(nav).getByRole("button", { name: "Aller à la signature" })).not.toBeNull();
    expect(nav.nextElementSibling).toBeNull();
  });

  it("« Aller à la signature » fait défiler jusqu'au cartouche", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Aller à la signature" }));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(cartouche());
  });

  it("l'indicateur suit le défilement : au bas du document, dernière page", () => {
    setup();
    readCharterToEnd();
    const n = viewer().querySelectorAll("[data-charter-page]").length;
    expect(screen.getByText(`Page ${n} sur ${n}`)).not.toBeNull();
  });

  it("zone d'approbation inactive tant que la fin n'est pas atteinte, avec la raison écrite (pas un champ vide)", () => {
    setup();
    fireEvent.change(screen.getByLabelText(/Nom et prénom/), { target: { value: "Jeanne Dupont" } });
    expect(approve().hasAttribute("disabled")).toBe(true);
    expect(approve().textContent).toMatch(/Lisez la charte jusqu'au bout/);
  });

  it("fin atteinte sans nom : inactive, « Saisissez votre nom » ; avec nom : active, le clic approuve", async () => {
    const { onAccept } = setup();
    readCharterToEnd();
    expect(approve().hasAttribute("disabled")).toBe(true);
    expect(approve().textContent).toMatch(/Saisissez votre nom/);
    fireEvent.change(screen.getByLabelText(/Nom et prénom/), { target: { value: "Jeanne Dupont" } });
    expect(approve().hasAttribute("disabled")).toBe(false);
    expect(approve().tagName).toBe("BUTTON");
    await act(async () => {
      fireEvent.click(approve());
    });
    await waitFor(() => expect(onAccept).toHaveBeenCalledTimes(1));
    expect(onAccept.mock.calls[0]?.[0]).toMatchObject({ name: "Jeanne Dupont", version: CHARTER_VERSION });
  });

  it("au clavier : Entrée dans le champ du nom approuve", async () => {
    const { onAccept } = setup();
    readCharterToEnd();
    const field = screen.getByLabelText(/Nom et prénom/);
    fireEvent.change(field, { target: { value: "Jeanne Dupont" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    await waitFor(() => expect(onAccept).toHaveBeenCalledTimes(1));
  });

  it("approuvée : la feuille porte la mention « Lu et approuvé — nom — date à HH h MM », et « Annuler » la retire", () => {
    const { onCancel } = setup(ACCEPTED);
    const stamp = screen.getByTestId("charter-signature");
    expect(cartouche().contains(stamp)).toBe(true);
    expect(stamp.textContent).toMatch(/Lu et approuvé — Jeanne Dupont — 25\/11\/2026 à \d{2} h \d{2}/);
    expect(stamp.textContent).toMatch(/Acceptation horodatée/);
    expect(screen.queryByLabelText(/Nom et prénom/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("n'écrit jamais « signature électronique » ni « qualifiée »", () => {
    const { container } = setup(ACCEPTED, async () => ({ saved: false }));
    expect(container.textContent?.toLowerCase()).not.toMatch(/signature électronique|qualifiée/);
    cleanup();
    const second = setup();
    readCharterToEnd();
    fireEvent.change(screen.getByLabelText(/Nom et prénom/), { target: { value: "Jeanne Dupont" } });
    expect(second.container.textContent?.toLowerCase()).not.toMatch(/signature électronique|qualifiée/);
  });

  it("approuvée : « Enregistrer une copie (PDF) » demande la copie et dit où elle est", async () => {
    const save = vi.fn(async () => ({ saved: true, path: "/Users/j/Documents/praxia-charte-acceptee.pdf" }));
    setup(ACCEPTED, save);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Enregistrer une copie \(PDF\)/ }));
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Copie enregistrée : praxia-charte-acceptee\.pdf/)).not.toBeNull();
  });

  it("copie : enregistrement annulé, rien n'est annoncé ; échec, l'erreur est écrite", async () => {
    const save = vi.fn().mockResolvedValueOnce({ saved: false }).mockRejectedValueOnce(new Error("disque"));
    setup(ACCEPTED, save);
    const button = screen.getByRole("button", { name: /Enregistrer une copie \(PDF\)/ });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(screen.queryByText(/Copie enregistrée/)).toBeNull();
    await act(async () => {
      fireEvent.click(button);
    });
    expect(await screen.findByText(/La copie n'a pas pu être enregistrée/)).not.toBeNull();
  });

  it("sans acceptation : pas de bouton de copie", () => {
    setup(null, async () => ({ saved: true }));
    expect(screen.queryByRole("button", { name: /Enregistrer une copie/ })).toBeNull();
  });

  it("enregistrement de l'acceptation refusé : l'erreur est écrite, l'étape reste à faire", async () => {
    const onAccept = vi.fn().mockRejectedValue(new Error("refus"));
    render(<CharterStep acceptance={null} onAccept={onAccept} onCancel={vi.fn()} now={() => NOW} />);
    readCharterToEnd();
    fireEvent.change(screen.getByLabelText(/Nom et prénom/), { target: { value: "Jeanne Dupont" } });
    await act(async () => {
      fireEvent.click(approve());
    });
    expect(await screen.findByText(/L'acceptation n'a pas pu être enregistrée/)).not.toBeNull();
    expect(screen.queryByTestId("charter-signature")).toBeNull();
  });
});
