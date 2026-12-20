import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { NewCaseDialog } from "../NewCaseDialog";
import { CONFLICT_CHECK_TIMEOUT_MS } from "../ConflictCheckPanel";
import {
  CASE_REFERENCE_STORAGE_KEY,
  saveCaseReferenceSettings,
} from "@/lib/cases/case-reference";

const navigateSpy = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateSpy };
});

const CLIENTS = [
  {
    id: "cli-1",
    cabinet_id: "cab-1",
    name: "Dupont, Marie",
    kind: "person",
    contact: null,
    phone: null,
    emails: [],
    address_line: null,
    postal_code: null,
    city: null,
    siret: null,
    notes: null,
    created_at: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "cli-2",
    cabinet_id: "cab-1",
    name: "SAS Méridien",
    kind: "company",
    contact: null,
    phone: null,
    emails: [],
    address_line: null,
    postal_code: null,
    city: null,
    siret: null,
    notes: null,
    created_at: "2026-01-02T00:00:00.000Z",
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFetch(overrides?: { create?: Response; conflicts?: unknown[] }) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    // Par défaut le contrôle des conflits répond « aucun conflit » : un échec bloque désormais la création rapide.
    if (url.includes("/v1/conflicts/check")) {
      return Promise.resolve(jsonResponse({ data: overrides?.conflicts ?? [] }));
    }
    if (url.includes("/v1/clients") && method === "GET") {
      return Promise.resolve(jsonResponse({ data: CLIENTS }));
    }
    if (url.includes("/v1/cases") && method === "POST") {
      return Promise.resolve(
        overrides?.create ??
          jsonResponse(
            {
              id: "new-uuid-123",
              reference: "AFF-2026-0007",
              client_name: "Dupont, Marie",
              matter: "Dossier client",
              sensitivity: "medium",
              jurisdiction_id: null,
              created_at: new Date().toISOString(),
              pieces_count: 0,
            },
            201,
          ),
      );
    }
    return Promise.reject(new TypeError(`unmocked fetch ${method} ${url}`));
  });
}

function renderDialog(props?: {
  onClose?: () => void;
  onCreated?: () => void;
  defaultClientId?: string;
  defaultClientName?: string;
}) {
  return render(
    <MemoryRouter initialEntries={["/cases"]}>
      <Routes>
        <Route
          path="/cases"
          element={
            <NewCaseDialog
              open
              onClose={props?.onClose ?? (() => {})}
              {...(props?.onCreated ? { onCreated: props.onCreated } : {})}
              {...(props?.defaultClientId ? { defaultClientId: props.defaultClientId } : {})}
              {...(props?.defaultClientName ? { defaultClientName: props.defaultClientName } : {})}
            />
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  navigateSpy.mockReset();
  localStorage.clear();
  saveCaseReferenceSettings({ prefix: "AFF", next: 7, year: 2026 });
  mockFetch();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("NewCaseDialog", () => {
  it("does not render when closed", () => {
    const { container } = render(
      <MemoryRouter>
        <NewCaseDialog open={false} onClose={() => {}} />
      </MemoryRouter>,
    );
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("propose l'avocat adverse et des juridictions françaises suggérées", async () => {
    renderDialog();
    const counsel = await screen.findByLabelText("Avocat adverse (optionnel)");
    expect((counsel as HTMLInputElement).maxLength).toBe(255);
    const court = screen.getByLabelText("Juridiction saisie") as HTMLInputElement;
    const listId = court.getAttribute("list");
    expect(listId).toBeTruthy();
    const datalist = document.getElementById(listId!);
    expect(datalist?.tagName).toBe("DATALIST");
    const values = Array.from(datalist!.querySelectorAll("option")).map((o) => o.getAttribute("value"));
    expect(values).toContain("Conseil de prud'hommes de ");
  });

  it("uses affaire labels and prefills an editable reference", async () => {
    renderDialog();
    expect(screen.getByRole("dialog", { name: "Nouvelle affaire" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Nouvelle affaire" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Créer l'affaire" })).toBeTruthy();

    const ref = await screen.findByLabelText("Référence");
    expect((ref as HTMLInputElement).value).toBe("AFF-2026-0007");
    expect((ref as HTMLInputElement).readOnly).toBe(false);
  });

  it("lets the avocat pick an existing client from the selector", async () => {
    renderDialog();
    fireEvent.click(await screen.findByRole("combobox", { name: "Client" }));
    fireEvent.click(await screen.findByRole("option", { name: "Dupont, Marie" }));
    expect(screen.getByRole("combobox", { name: "Client" }).textContent).toContain(
      "Dupont, Marie",
    );
  });

  it("propose Vous représentez / Partie adverse / Juridiction saisie / Objet de l'affaire", async () => {
    renderDialog();
    await screen.findByRole("combobox", { name: "Client" });
    expect(screen.getByRole("radiogroup", { name: "Vous représentez" })).toBeTruthy();
    for (const name of ["Le demandeur", "Le défendeur", "Autre"]) {
      expect(screen.getByRole("radio", { name })).toBeTruthy();
    }
    expect(screen.getByLabelText("Partie adverse")).toBeTruthy();
    expect(screen.getByLabelText("Juridiction saisie").getAttribute("placeholder")).toBe("Conseil de prud'hommes de Lyon");
    expect(screen.getByLabelText("Objet de l'affaire")).toBeTruthy();
  });

  it("Vous représentez : astérisque visible et aria-required", async () => {
    renderDialog();
    await screen.findByRole("combobox", { name: "Client" });
    expect(screen.getByRole("radiogroup", { name: "Vous représentez" }).getAttribute("aria-required")).toBe("true");
    expect(document.getElementById("new-case-role-label")?.textContent).toContain("*");
  });

  it("refuse la création tant que la partie représentée n'est pas choisie", async () => {
    const fetchSpy = mockFetch();
    renderDialog();
    fireEvent.click(await screen.findByRole("combobox", { name: "Client" }));
    fireEvent.click(await screen.findByRole("option", { name: "Dupont, Marie" }));
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Indiquez la partie que vous représentez");
    expect(fetchSpy.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("shows an option to create a new client", async () => {
    renderDialog();
    fireEvent.click(await screen.findByRole("combobox", { name: "Client" }));
    expect(screen.getByRole("button", { name: /Créer un nouveau client/ })).toBeTruthy();
  });

  it("creates the case with client_id, increments the counter, and navigates", async () => {
    const fetchSpy = mockFetch();
    const onClose = vi.fn();
    const onCreated = vi.fn();
    renderDialog({ onClose, onCreated });

    fireEvent.click(await screen.findByRole("combobox", { name: "Client" }));
    fireEvent.click(await screen.findByRole("option", { name: "Dupont, Marie" }));
    fireEvent.click(screen.getByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône-Mécanique SAS" } });
    fireEvent.change(screen.getByLabelText("Juridiction saisie"), { target: { value: "Conseil de prud'hommes de Lyon" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));

    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    expect(onClose).toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalled();

    const post = fetchSpy.mock.calls.find(([, init]) => init?.method === "POST");
    expect(post).toBeTruthy();
    expect(JSON.parse(post![1]!.body as string)).toEqual({
      reference: "AFF-2026-0007",
      client_name: "Dupont, Marie",
      client_id: "cli-1",
      client_role: "demandeur",
      opposing_party: "Ateliers Rhône-Mécanique SAS",
      court: "Conseil de prud'hommes de Lyon",
      conflict_checked_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      conflict_hits: [],
    });
    expect(JSON.parse(localStorage.getItem(CASE_REFERENCE_STORAGE_KEY) ?? "{}").next).toBe(8);
  });

  it("contrôle les conflits à la saisie, n'empêche pas la création et enregistre la date du contrôle", async () => {
    const hits = [{ kind: "partie_adverse", label: "M. Marc DURAND", caseId: "c3", caseReference: "AFF-2026-0003" }];
    const base = mockFetch({ conflicts: hits });
    renderDialog({ defaultClientId: "cli-9", defaultClientName: "Marc Durand" });
    expect((await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 })).textContent).toBe(
      "Possible conflit : « M. Marc DURAND » est partie adverse dans AFF-2026-0003.",
    );
    fireEvent.click(screen.getByRole("radio", { name: "Autre" }));
    fireEvent.click(screen.getByRole("button", { name: "Créer malgré le conflit signalé" }));
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    const post = base.mock.calls.find(([, init]) => init?.method === "POST");
    const body = JSON.parse(post![1]!.body as string) as Record<string, unknown>;
    expect(body.conflict_hits).toEqual(hits);
    expect(String(body.conflict_checked_at)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("l'avocat adverse saisi passe aussi au contrôle des conflits", async () => {
    const base = mockFetch();
    renderDialog();
    fireEvent.change(await screen.findByLabelText("Avocat adverse (optionnel)"), { target: { value: "Jean Roux" } });
    await waitFor(
      () => expect(base.mock.calls.some(([u]) => String(u).includes("/v1/conflicts/check?name=Jean+Roux&role=adverse"))).toBe(true),
      { timeout: 3000 },
    );
  });

  it("plus de 20 résultats de contrôle : l'affaire se crée avec les 20 que le serveur accepte", async () => {
    const hits = Array.from({ length: 21 }, (_, i) => ({ kind: "piece", label: `Pièce ${i}`, caseId: `c${i}`, caseReference: `AFF-${i}` }));
    const base = mockFetch({ conflicts: hits });
    renderDialog({ defaultClientId: "cli-9", defaultClientName: "Marc Durand" });
    await screen.findAllByText(/Possible conflit/, undefined, { timeout: 3000 });
    fireEvent.click(screen.getByRole("radio", { name: "Autre" }));
    fireEvent.click(screen.getByRole("button", { name: "Créer malgré le conflit signalé" }));
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    const post = base.mock.calls.find(([, init]) => init?.method === "POST");
    const body = JSON.parse(post![1]!.body as string) as { conflict_hits: unknown[] };
    expect(body.conflict_hits).toHaveLength(20);
  });

  it("avocat adverse rempli : « Créer l'affaire » attend la fin du contrôle", async () => {
    const base = mockFetch();
    renderDialog({ defaultClientId: "cli-9", defaultClientName: "Marc Durand" });
    fireEvent.change(await screen.findByLabelText("Avocat adverse (optionnel)"), { target: { value: "Jean Roux" } });
    fireEvent.click(screen.getByRole("radio", { name: "Autre" }));
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(screen.getByRole("button", { name: "Contrôle des conflits…" })).toBeTruthy();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"), { timeout: 3000 });
    const urls = base.mock.calls.map(([u]) => String(u));
    const counsel = urls.findIndex((u) => u.includes("name=Jean+Roux&role=adverse"));
    const postAt = base.mock.calls.findIndex(([, init]) => init?.method === "POST");
    expect(counsel).toBeGreaterThanOrEqual(0);
    expect(counsel).toBeLessThan(postAt);
  });

  it("keeps a preselected client from the fiche but still uses the selector", async () => {
    renderDialog({ defaultClientId: "cli-2", defaultClientName: "SAS Méridien" });
    const combo = await screen.findByRole("combobox", { name: "Client" });
    expect(combo.textContent).toContain("SAS Méridien");
    expect(screen.queryByRole("textbox", { name: "Client" })).toBeNull();
  });

  it("surfaces an inline error when the request fails", async () => {
    mockFetch({
      create: new Response("nope", { status: 400, statusText: "Bad Request" }),
    });
    renderDialog();
    fireEvent.click(await screen.findByRole("combobox", { name: "Client" }));
    fireEvent.click(await screen.findByRole("option", { name: "Dupont, Marie" }));
    fireEvent.click(screen.getByRole("radio", { name: "Autre" }));
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("Échap ferme Nouvelle affaire", async () => {
    const onClose = vi.fn();
    renderDialog({ onClose });
    await screen.findByRole("combobox", { name: "Client" });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("Nouvelle affaire : erreurs Référence/Client sous chaque champ", async () => {
    renderDialog();
    const ref = await screen.findByLabelText("Référence");
    fireEvent.change(ref, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(ref.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(ref.getAttribute("aria-describedby")!)?.textContent).toBe("La référence est obligatoire.");
    const combo = screen.getByRole("combobox", { name: "Client" });
    expect(combo.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(combo.getAttribute("aria-describedby")!)?.textContent).toBe("Choisissez un client.");
  });

  it("Référence et Client : astérisque visible et aria-required", async () => {
    renderDialog();
    expect((await screen.findByLabelText("Référence")).getAttribute("aria-required")).toBe("true");
    expect(screen.getByRole("combobox", { name: "Client" }).getAttribute("aria-required")).toBe("true");
    expect(screen.getAllByText("*").length).toBeGreaterThanOrEqual(2);
  });

  it("l'erreur d'un champ disparaît quand on le corrige", async () => {
    renderDialog();
    const ref = await screen.findByLabelText("Référence");
    fireEvent.change(ref, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(screen.getByText("La référence est obligatoire.")).toBeTruthy();
    fireEvent.change(ref, { target: { value: "AFF-1" } });
    expect(screen.queryByText("La référence est obligatoire.")).toBeNull();
    expect(ref.getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Autre" }));
    expect(screen.queryByText("Indiquez la partie que vous représentez.")).toBeNull();
  });

  it("Échap rend le focus au bouton qui a ouvert le dialogue", async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <MemoryRouter>
          <button onClick={() => setOpen(true)}>ouvrir</button>
          <NewCaseDialog open={open} onClose={() => setOpen(false)} />
        </MemoryRouter>
      );
    }
    render(<Host />);
    const btn = screen.getByRole("button", { name: "ouvrir" });
    btn.focus();
    fireEvent.click(btn);
    await screen.findByRole("dialog", { name: "Nouvelle affaire" });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(btn);
  });

  it("n° 17 : Échap après saisie d'une partie adverse → « Abandonner la saisie ? », rien n'est perdu sans confirmation", async () => {
    const onClose = vi.fn();
    renderDialog({ onClose });
    fireEvent.change(await screen.findByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône-Mécanique SAS" } });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const ask = await screen.findByRole("alertdialog", { name: "Abandonner la saisie ?" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Continuer la saisie" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((screen.getByLabelText("Partie adverse") as HTMLInputElement).value).toBe("Ateliers Rhône-Mécanique SAS");
  });

  it("conflits : clic rapide puis conflit trouvé → rien n'est créé, le conflit reste affiché et un second clic explicite crée", async () => {
    const hits = [{ kind: "partie_adverse", label: "Ateliers Rhône", caseId: "c3", caseReference: "AFF-2026-0003" }];
    const { base, release } = gatedConflicts((url) => (url.includes("role=adverse") ? { data: hits } : { data: [] }));
    renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(await screen.findByRole("button", { name: "Contrôle des conflits…" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 600));
    expect(posted(base)).toBe(false);
    release();
    expect(await screen.findByText(/Possible conflit/)).toBeTruthy();
    const confirm = await screen.findByRole("button", { name: "Créer malgré le conflit signalé" });
    await new Promise((r) => setTimeout(r, 50));
    expect(posted(base)).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    const body = postBody(base);
    expect(body.conflict_hits).toEqual(hits);
    expect(String(body.conflict_checked_at)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("conflits : pendant l'attente, le bouton reste focalisable (aria-disabled) et un second clic ne crée rien de plus", async () => {
    const { base, release } = gatedConflicts(() => ({ data: [] }));
    renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    const submit = screen.getByRole("button", { name: "Créer l'affaire" });
    submit.focus();
    fireEvent.click(submit);
    const waiting = await screen.findByRole("button", { name: "Contrôle des conflits…" });
    expect((waiting as HTMLButtonElement).disabled).toBe(false);
    expect(waiting.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(waiting);
    fireEvent.click(waiting);
    release();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    expect(base.mock.calls.filter(([, i]) => i?.method === "POST")).toHaveLength(1);
  });

  it("conflits : conflit trouvé après une demande de création → annoncé en alerte", async () => {
    const hits = [{ kind: "partie_adverse", label: "Ateliers Rhône", caseId: "c3", caseReference: "AFF-2026-0003" }];
    const { release } = gatedConflicts((url) => (url.includes("role=adverse") ? { data: hits } : { data: [] }));
    renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    await screen.findByRole("button", { name: "Contrôle des conflits…" });
    release();
    const line = await screen.findByText(/Possible conflit/, undefined, { timeout: 3000 });
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
  });

  it("conflits : saisie modifiée après le conflit qui a bloqué la création → le nouveau résultat n'est plus une alerte", async () => {
    const hits = (label: string) => [{ kind: "partie_adverse", label, caseId: "c3", caseReference: "AFF-2026-0003" }];
    const { release } = gatedConflicts((url) =>
      url.includes("role=adverse") ? { data: hits(url.includes("Lyon") ? "Ateliers Lyon" : "Ateliers Rhône") } : { data: [] },
    );
    renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    await screen.findByRole("button", { name: "Contrôle des conflits…" });
    release();
    const first = await screen.findByText(/Possible conflit : « Ateliers Rhône »/, undefined, { timeout: 3000 });
    expect(first.closest("[role]")?.getAttribute("role")).toBe("alert");
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Lyon" } });
    const second = await screen.findByText(/Possible conflit : « Ateliers Lyon »/, undefined, { timeout: 3000 });
    expect(second.closest("[role]")?.getAttribute("role")).toBe("status");
  });

  it("conflits : partie adverse modifiée pendant que la création attend → la création attend le nouveau contrôle et part avec la nouvelle saisie", async () => {
    const hits = [{ kind: "partie_adverse", label: "Ateliers", caseId: "c3", caseReference: "AFF-2026-0003" }];
    // Seule l'ancienne saisie « Ateliers » a un conflit : si son résultat fuyait, la création serait bloquée ou fausse.
    const { base, release } = gatedConflicts((url) => (url.includes("name=Ateliers&") ? { data: hits } : { data: [] }));
    renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    await screen.findByRole("button", { name: "Contrôle des conflits…" });
    await new Promise((r) => setTimeout(r, 500));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Société Lumière" } });
    await new Promise((r) => setTimeout(r, 500));
    expect(posted(base)).toBe(false);
    release();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    const body = postBody(base);
    expect(body.opposing_party).toBe("Société Lumière");
    expect(body.conflict_hits).toEqual([]);
  });

  it("conflits : clic rapide puis aucun conflit → l'affaire est créée avec la date du contrôle", async () => {
    const { base, release } = gatedConflicts(() => ({ data: [] }));
    renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(await screen.findByRole("button", { name: "Contrôle des conflits…" })).toBeTruthy();
    release();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    const body = postBody(base);
    expect(body.conflict_hits).toEqual([]);
    expect(String(body.conflict_checked_at)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("conflits : clic rapide puis contrôle en échec → rien n'est créé ; Réessayer proposé ; second clic explicite pour créer sans contrôle", async () => {
    const base = mockFetch();
    const inner = base.getMockImplementation()!;
    base.mockImplementation((input, init) =>
      String(input).includes("/v1/conflicts/check") ? Promise.reject(new TypeError("réseau")) : inner(input, init),
    );
    renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(await screen.findByText("Le contrôle des conflits n'a pas pu être fait.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeTruthy();
    const create = await screen.findByRole("button", { name: "Créer sans contrôle des conflits" });
    await new Promise((r) => setTimeout(r, 50));
    expect(posted(base)).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/new-uuid-123"));
    const body = postBody(base);
    expect(body).not.toHaveProperty("conflict_checked_at");
    expect(body).not.toHaveProperty("conflict_hits");
  });

  it("conflits : contrôle qui ne répond pas → Annuler reste actif, et passé le délai le contrôle est signalé en échec sans rien créer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { base } = gatedConflicts(() => ({ data: [] }));
      renderDialog({ defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
      fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
      fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône" } });
      fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
      expect(await screen.findByRole("button", { name: "Contrôle des conflits…" })).toBeTruthy();
      expect((screen.getByRole("button", { name: "Annuler" }) as HTMLButtonElement).disabled).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(CONFLICT_CHECK_TIMEOUT_MS + 1000);
      });
      expect(await screen.findByText("Le contrôle des conflits n'a pas pu être fait.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Créer sans contrôle des conflits" })).toBeTruthy();
      expect(posted(base)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("conflits : Annuler pendant l'attente annule la création demandée", async () => {
    const { base, release } = gatedConflicts(() => ({ data: [] }));
    const onClose = vi.fn();
    renderDialog({ onClose, defaultClientId: "cli-1", defaultClientName: "Dupont, Marie" });
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Ateliers Rhône" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(await screen.findByRole("button", { name: "Contrôle des conflits…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    const ask = await screen.findByRole("alertdialog", { name: "Abandonner la saisie ?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Continuer la saisie" }));
    release();
    expect(await screen.findByText("Aucun conflit trouvé dans vos affaires et vos pièces.", undefined, { timeout: 3000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(posted(base)).toBe(false);
    expect(screen.getByRole("button", { name: "Créer l'affaire" })).toBeTruthy();
  });

  it("conflits : rouvrir le dialogue avec le même client ne laisse pas créer pendant le contrôle", async () => {
    const { base } = gatedConflicts(() => ({ data: [] }));
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <MemoryRouter>
          <button onClick={() => setOpen((o) => !o)}>basculer</button>
          <NewCaseDialog open={open} onClose={() => setOpen(false)} defaultClientId="cli-1" defaultClientName="Dupont, Marie" />
        </MemoryRouter>
      );
    }
    render(<Host />);
    await screen.findByRole("dialog", { name: "Nouvelle affaire" });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "basculer" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Le demandeur" }));
    fireEvent.click(screen.getByRole("button", { name: "Créer l'affaire" }));
    expect(await screen.findByRole("button", { name: "Contrôle des conflits…" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(posted(base)).toBe(false);
  });

});

/** Contrôle des conflits retenu jusqu'à `release()` (jamais relâché : contrôle qui ne répond pas). */
function gatedConflicts(answer: (url: string) => unknown) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const base = mockFetch();
  const inner = base.getMockImplementation()!;
  base.mockImplementation((input, init) =>
    String(input).includes("/v1/conflicts/check") ? gate.then(() => jsonResponse(answer(String(input)))) : inner(input, init),
  );
  return { base, release };
}

function posted(spy: ReturnType<typeof mockFetch>): boolean {
  return spy.mock.calls.some(([, i]) => i?.method === "POST");
}

function postBody(spy: ReturnType<typeof mockFetch>): Record<string, unknown> {
  const post = spy.mock.calls.find(([, i]) => i?.method === "POST");
  return JSON.parse(post![1]!.body as string) as Record<string, unknown>;
}
