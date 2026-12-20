import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ApiError } from "@/lib/api/client";
import { monthStartLocal, todayLocal } from "@/lib/dates/local-day";
import { FeesTab } from "../case-detail/FeesTab";

const exportMock = vi.hoisted(() => ({ exportCaseDocx: vi.fn(), downloadBlob: vi.fn() }));
vi.mock("@/lib/api/exports", () => ({ exportCaseDocx: exportMock.exportCaseDocx }));
vi.mock("@/lib/download", () => ({ downloadBlob: exportMock.downloadBlob }));

type Entry = {
  id: string;
  case_id: string;
  work_date: string;
  minutes: number;
  description: string;
  billable: boolean;
  created_at: string;
};
type Agreement = {
  case_id: string;
  mode: "horaire" | "forfait" | "resultat" | "mixte";
  hourly_rate_cents: number | null;
  flat_fee_cents: number | null;
  success_fee_pct: number | null;
  vat_rate_pct: number | null;
  signed_at: string | null;
  notes: string | null;
  updated_at: string;
};

const mk = (over: Partial<Entry> & { id: string }): Entry => ({
  case_id: "case-1",
  work_date: "2026-11-10",
  minutes: 30,
  description: "",
  billable: true,
  created_at: "2026-11-10T10:00:00.000Z",
  ...over,
});

let entries: Entry[];
let agreement: Agreement | null;
let failEntriesGet = false;
let failPost = false;
/** Convention remplie depuis l'affaire (aperçu avant l'export) ; `null` : le remplissage échoue. */
let conventionFill: { text: string; missing: string[] } | null = { text: "Convention complète.", missing: [] };
const calls: Array<{ method: string; path: string; body: Record<string, unknown> | undefined }> = [];

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    apiFetch: vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ method, path, body });
      if (path === "/v1/templates") {
        return Promise.resolve({
          data: [{ id: "tpl-conv", name: "Convention d'honoraires (trame)", kind: "convention", body: "", is_builtin: true, created_at: "", updated_at: "" }],
        });
      }
      if (path.endsWith("/templates/tpl-conv/fill")) {
        return conventionFill ? Promise.resolve(conventionFill) : Promise.reject(new actual.ApiError(500, "boom"));
      }
      if (path.endsWith("/fee-agreement")) {
        if (method === "PUT") {
          agreement = { case_id: "case-1", updated_at: "2026-11-14T10:00:00.000Z", ...(body as Omit<Agreement, "case_id" | "updated_at">) };
          return Promise.resolve(agreement);
        }
        return Promise.resolve({ data: agreement });
      }
      if (method === "GET") {
        return failEntriesGet ? Promise.reject(new actual.ApiError(500, "boom")) : Promise.resolve({ data: entries });
      }
      if (method === "POST") {
        if (failPost) return Promise.reject(new actual.ApiError(500, "boom"));
        const e = mk({ id: `e${entries.length + 1}`, ...(body as Partial<Entry>) });
        entries = [e, ...entries];
        return Promise.resolve(e);
      }
      const id = path.split("/").pop()!;
      entries = entries.filter((e) => e.id !== id);
      return Promise.resolve({ deleted: true });
    }),
  };
});

function renderTab() {
  return render(
    <MemoryRouter initialEntries={["/cases/case-1/fees"]}>
      <Routes>
        <Route path="/cases/:id/fees" element={<FeesTab />} />
      </Routes>
    </MemoryRouter>,
  );
}

const plain = (s: string | null | undefined) => (s ?? "").replace(/[\u202f\u00a0]/g, " ");
const posts = () => calls.filter((c) => c.method === "POST");
const puts = () => calls.filter((c) => c.method === "PUT");
const input = (name: string | RegExp) => screen.getByLabelText(name) as HTMLInputElement;

describe("FeesTab", () => {
  beforeEach(() => {
    entries = [];
    agreement = null;
    failEntriesGet = false;
    failPost = false;
    conventionFill = { text: "Convention complète.", missing: [] };
    calls.length = 0;
    exportMock.exportCaseDocx.mockReset();
    exportMock.downloadBlob.mockReset();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.useRealTimers();
  });

  it("trois blocs : Chronomètre, Ajouter du temps, Convention d'honoraires ; état vide du tableau", async () => {
    renderTab();
    expect(await screen.findByRole("heading", { name: "Chronomètre" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Convention d'honoraires" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ajouter du temps" })).toBeTruthy();
    expect(await screen.findByText("Aucun temps saisi pour cette affaire.")).toBeTruthy();
    expect(screen.queryByText(/Montant estimé/)).toBeNull();
  });

  it("tableau des saisies, total « 1 h 30 » (30 + 45 + 15) et « Montant estimé : 1 350,00 € HT »", async () => {
    entries = [
      mk({ id: "a", minutes: 30, description: "Étude du dossier", work_date: "2026-11-12" }),
      mk({ id: "b", minutes: 45, description: "Appel au client", work_date: "2026-11-10" }),
      mk({ id: "c", minutes: 15, description: "Lettre", work_date: "2026-11-10" }),
    ];
    agreement = { case_id: "case-1", mode: "horaire", hourly_rate_cents: 90000, flat_fee_cents: null, success_fee_pct: null, vat_rate_pct: null, signed_at: null, notes: null, updated_at: "x" };
    renderTab();
    const table = await screen.findByRole("table", { name: "Temps passé" });
    expect(within(table).getByText("Étude du dossier")).toBeTruthy();
    expect(within(table).getByText("12 novembre 2026")).toBeTruthy();
    expect(within(table).getByText("45 min")).toBeTruthy();
    expect(screen.getByText("Total : 1 h 30")).toBeTruthy();
    await waitFor(() => expect(plain(screen.getByText(/Montant estimé/).textContent)).toBe("Montant estimé : 1 350,00 € HT"));
  });

  it("saisie non facturable : comptée au total mais pas dans le montant estimé", async () => {
    entries = [mk({ id: "a", minutes: 60 }), mk({ id: "b", minutes: 30, billable: false })];
    agreement = { case_id: "case-1", mode: "mixte", hourly_rate_cents: 90000, flat_fee_cents: 10000, success_fee_pct: null, vat_rate_pct: null, signed_at: null, notes: null, updated_at: "x" };
    renderTab();
    expect(await screen.findByText("Total : 1 h 30")).toBeTruthy();
    expect(screen.getByText("dont facturable : 1 h")).toBeTruthy();
    await waitFor(() => expect(plain(screen.getByText(/Montant estimé/).textContent)).toBe("Montant estimé : 900,00 € HT"));
  });

  it("pas de montant estimé pour un forfait, ni sans taux horaire", async () => {
    entries = [mk({ id: "a", minutes: 60 })];
    agreement = { case_id: "case-1", mode: "forfait", hourly_rate_cents: null, flat_fee_cents: 120000, success_fee_pct: null, vat_rate_pct: null, signed_at: null, notes: null, updated_at: "x" };
    const { unmount } = renderTab();
    await screen.findByText("Total : 1 h");
    await waitFor(() => expect(input("Forfait (€ HT)").value).toBe("1200,00"));
    expect(screen.queryByText(/Montant estimé/)).toBeNull();
    unmount();
    agreement = { ...agreement, mode: "horaire", hourly_rate_cents: null, flat_fee_cents: null };
    renderTab();
    await screen.findByText("Total : 1 h");
    await waitFor(() => expect(screen.getByRole("button", { name: "Horaire", pressed: true })).toBeTruthy());
    expect(screen.queryByText(/Montant estimé/)).toBeNull();
  });

  it("chronomètre : Démarrer → « Chronomètre en cours » (role=status), temps en aria-live=off, Arrêter", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Démarrer" }));
    expect((await screen.findByRole("status")).textContent).toBe("Chronomètre en cours");
    expect(screen.getByRole("timer").getAttribute("aria-live")).toBe("off");
    expect(screen.getByRole("button", { name: "Arrêter" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Démarrer" })).toBeNull();
    expect(localStorage.getItem("praxia:stopwatch:case-1")).not.toBeNull();
  });

  it("Arrêter : ouvre « Ajouter du temps » prérempli (durée, date du jour) et n'enregistre rien", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 14, 23, 30));
    localStorage.setItem("praxia:stopwatch:case-1", String(Date.now() - 90 * 60_000));
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Arrêter" }));
    expect(input("Durée (h:mm ou minutes)").value).toBe("1:30");
    expect(input("Date").value).toBe("2026-11-14");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts()).toHaveLength(0);
    expect(localStorage.getItem("praxia:stopwatch:case-1")).toBeNull();
    expect(screen.getByRole("button", { name: "Démarrer" })).toBeTruthy();
  });

  it("Arrêter après plus de 12 h : message role=alert, durée à vérifier, rien d'enregistré", async () => {
    localStorage.setItem("praxia:stopwatch:case-1", String(Date.now() - 13 * 3_600_000));
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Arrêter" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Le chronomètre a tourné plus de 12 heures. Vérifiez la durée avant d'enregistrer.");
    expect(input("Durée (h:mm ou minutes)").value).toBe("13:00");
    expect(posts()).toHaveLength(0);
  });

  it("ajouter du temps : POST {work_date, minutes, description, billable} puis la saisie apparaît", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter du temps" }));
    fireEvent.change(input("Date"), { target: { value: "2026-11-09" } });
    fireEvent.change(input("Durée (h:mm ou minutes)"), { target: { value: "1:30" } });
    fireEvent.change(input("Description"), { target: { value: "Rédaction de la mise en demeure" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer le temps" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toMatchObject({
      path: "/v1/cases/case-1/time-entries",
      body: { work_date: "2026-11-09", minutes: 90, description: "Rédaction de la mise en demeure", billable: true },
    });
    const table = await screen.findByRole("table", { name: "Temps passé" });
    expect(within(table).getByText("Rédaction de la mise en demeure")).toBeTruthy();
    expect(screen.getByText("Total : 1 h 30")).toBeTruthy();
  });

  it("« 2 » se lit 2 minutes : l'aperçu dit la durée comprise avant l'enregistrement", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter du temps" }));
    const field = input("Durée (h:mm ou minutes)");
    fireEvent.change(field, { target: { value: "2" } });
    const hint = screen.getByText("Durée comprise : 2 min.");
    expect(field.getAttribute("aria-describedby")).toContain(hint.id);
    fireEvent.change(field, { target: { value: "2:00" } });
    expect(screen.getByText("Durée comprise : 2 h.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "abc" } });
    expect(screen.queryByText(/Durée comprise/)).toBeNull();
  });

  it("minutes seules (« 90 ») acceptées ; interrupteur Facturable désactivé → billable faux", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter du temps" }));
    fireEvent.change(input("Durée (h:mm ou minutes)"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("switch", { name: "Facturable" }));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer le temps" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]?.body).toMatchObject({ minutes: 90, billable: false });
  });

  it.each(["", "abc", "0", "0:00", "1:75", "1441", "25:00"])("durée invalide « %s » : erreur inline, aucun POST", async (bad) => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter du temps" }));
    fireEvent.change(input("Durée (h:mm ou minutes)"), { target: { value: bad } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer le temps" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Saisissez une durée entre 1 minute et 24 h, par exemple 1:30 ou 90.");
    expect(input("Durée (h:mm ou minutes)").getAttribute("aria-invalid")).toBe("true");
    expect(posts()).toHaveLength(0);
  });

  it("date vide : erreur inline, aucun POST", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter du temps" }));
    fireEvent.change(input("Date"), { target: { value: "" } });
    fireEvent.change(input("Durée (h:mm ou minutes)"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer le temps" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Indiquez le jour travaillé.");
    expect(posts()).toHaveLength(0);
  });

  it("échec d'enregistrement : alerte, le formulaire garde la saisie", async () => {
    failPost = true;
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter du temps" }));
    fireEvent.change(input("Durée (h:mm ou minutes)"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer le temps" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Le temps n'a pas pu être enregistré. Réessayez.");
    expect(input("Durée (h:mm ou minutes)").value).toBe("45");
  });

  it("suppression : confirmation « Supprimer cette saisie ? », annulation sans effet, puis suppression", async () => {
    entries = [mk({ id: "a", minutes: 30, description: "Appel" }), mk({ id: "b", minutes: 45, description: "Étude" })];
    renderTab();
    await screen.findByRole("table", { name: "Temps passé" });
    fireEvent.click(screen.getByRole("button", { name: "Supprimer la saisie « Appel »" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Supprimer cette saisie ?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Supprimer la saisie « Appel »" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.path === "/v1/cases/case-1/time-entries/a")).toBe(true));
    await waitFor(() => expect(screen.queryByText("Appel")).toBeNull());
    expect(screen.getByText("Total : 45 min")).toBeTruthy();
  });

  it("saisies non chargées : message d'erreur role=alert", async () => {
    failEntriesGet = true;
    renderTab();
    expect((await screen.findByText("Le temps passé n'a pas pu être chargé. Réessayez dans un instant.")).getAttribute("role")).toBe("alert");
  });

  it("convention horaire : PUT en centimes (virgule française), champs sans objet à null, puis « Convention enregistrée »", async () => {
    renderTab();
    await screen.findByRole("heading", { name: "Convention d'honoraires" });
    expect(screen.getByRole("button", { name: "Horaire", pressed: true })).toBeTruthy();
    expect(screen.queryByLabelText("Forfait (€ HT)")).toBeNull();
    expect(input("TVA (%)").value).toBe("");
    fireEvent.change(input("TVA (%)"), { target: { value: "20" } });
    fireEvent.change(input("Taux horaire (€ HT)"), { target: { value: "150,50" } });
    fireEvent.change(input("Date de signature"), { target: { value: "2026-11-02" } });
    fireEvent.change(screen.getByLabelText("Notes") as HTMLTextAreaElement, { target: { value: "Acompte de 500 € versé" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la convention" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toMatchObject({ path: "/v1/cases/case-1/fee-agreement" });
    expect(puts()[0]?.body).toEqual({
      mode: "horaire",
      hourly_rate_cents: 15050,
      flat_fee_cents: null,
      success_fee_pct: null,
      vat_rate_pct: 20,
      signed_at: "2026-11-02",
      notes: "Acompte de 500 € versé",
    });
    expect((await screen.findByText("Convention enregistrée")).getAttribute("role")).toBe("status");
  });

  it("changer de mode affiche les champs du mode : forfait → « Forfait (€ HT) » ; résultat → « Honoraire de résultat (%) » ; mixte → les trois", async () => {
    renderTab();
    await screen.findByRole("heading", { name: "Convention d'honoraires" });
    fireEvent.click(screen.getByRole("button", { name: "Forfait" }));
    expect(screen.getByLabelText("Forfait (€ HT)")).toBeTruthy();
    expect(screen.queryByLabelText("Taux horaire (€ HT)")).toBeNull();
    expect(screen.queryByLabelText("Honoraire de résultat (%)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Résultat" }));
    expect(screen.getByLabelText("Honoraire de résultat (%)")).toBeTruthy();
    expect(screen.queryByLabelText("Forfait (€ HT)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mixte" }));
    expect(screen.getByLabelText("Taux horaire (€ HT)")).toBeTruthy();
    expect(screen.getByLabelText("Forfait (€ HT)")).toBeTruthy();
    expect(screen.getByLabelText("Honoraire de résultat (%)")).toBeTruthy();
  });

  it("convention forfait : forfait « 1 200,50 » → 120050 centimes, taux horaire null", async () => {
    renderTab();
    await screen.findByRole("heading", { name: "Convention d'honoraires" });
    fireEvent.click(screen.getByRole("button", { name: "Forfait" }));
    fireEvent.change(input("Forfait (€ HT)"), { target: { value: "1 200,50" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la convention" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]?.body).toMatchObject({ mode: "forfait", flat_fee_cents: 120050, hourly_rate_cents: null, success_fee_pct: null });
  });

  it("convention existante : champs préremplis, TVA nulle affichée vide ; le montant estimé suit l'enregistrement", async () => {
    entries = [mk({ id: "a", minutes: 60 })];
    agreement = { case_id: "case-1", mode: "mixte", hourly_rate_cents: 20000, flat_fee_cents: 50000, success_fee_pct: 7.5, vat_rate_pct: null, signed_at: "2026-11-01", notes: "À revoir", updated_at: "x" };
    renderTab();
    await waitFor(() => expect(input("Taux horaire (€ HT)").value).toBe("200,00"));
    expect(input("Forfait (€ HT)").value).toBe("500,00");
    expect(input("Honoraire de résultat (%)").value).toBe("7,5");
    expect(input("TVA (%)").value).toBe("");
    expect(input("Date de signature").value).toBe("2026-11-01");
    expect((screen.getByLabelText("Notes") as HTMLTextAreaElement).value).toBe("À revoir");
    await waitFor(() => expect(plain(screen.getByText(/Montant estimé/).textContent)).toBe("Montant estimé : 200,00 € HT"));
    fireEvent.change(input("Taux horaire (€ HT)"), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la convention" }));
    await waitFor(() => expect(plain(screen.getByText(/Montant estimé/).textContent)).toBe("Montant estimé : 300,00 € HT"));
  });

  it.each([
    ["Taux horaire (€ HT)", "abc"],
    ["Taux horaire (€ HT)", "-5"],
    ["Taux horaire (€ HT)", "1,234"],
    ["TVA (%)", "150"],
  ])("convention : « %s » = « %s » invalide → erreur inline, aucun PUT", async (label, bad) => {
    renderTab();
    await screen.findByRole("heading", { name: "Convention d'honoraires" });
    fireEvent.change(input(label), { target: { value: bad } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la convention" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Saisissez/);
    expect(puts()).toHaveLength(0);
  });

  it("TVA non renseignée : champ vide (placeholder « ex. 20 »), jamais 20 présumé → PUT avec vat_rate_pct null", async () => {
    agreement = { case_id: "case-1", mode: "horaire", hourly_rate_cents: 20000, flat_fee_cents: null, success_fee_pct: null, vat_rate_pct: null, signed_at: null, notes: null, updated_at: "x" };
    renderTab();
    await waitFor(() => expect(input("Taux horaire (€ HT)").value).toBe("200,00"));
    expect(input("TVA (%)").value).toBe("");
    expect(input("TVA (%)").placeholder).toBe("ex. 20");
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la convention" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]?.body).toMatchObject({ vat_rate_pct: null });
  });

  it("TVA enregistrée à 5,5 : réaffichée « 5,5 »", async () => {
    agreement = { case_id: "case-1", mode: "horaire", hourly_rate_cents: 20000, flat_fee_cents: null, success_fee_pct: null, vat_rate_pct: 5.5, signed_at: null, notes: null, updated_at: "x" };
    renderTab();
    await waitFor(() => expect(input("TVA (%)").value).toBe("5,5"));
  });

  it("champ de convention vidé : envoyé à null", async () => {
    renderTab();
    await screen.findByRole("heading", { name: "Convention d'honoraires" });
    fireEvent.change(input("TVA (%)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la convention" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]?.body).toMatchObject({ mode: "horaire", hourly_rate_cents: null, vat_rate_pct: null, signed_at: null, notes: null });
  });

  describe("exports Word", () => {
    const blob = new Blob(["PK"]);
    const convention = () => screen.getByRole("button", { name: "Convention (Word)" }) as HTMLButtonElement;
    const note = () => screen.getByRole("button", { name: "Note d'honoraires (Word)" }) as HTMLButtonElement;

    it("deux boutons, période par défaut : du 1er du mois local à aujourd'hui", async () => {
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      expect(convention()).toBeTruthy();
      expect(note()).toBeTruthy();
      expect(input("Du").type).toBe("date");
      expect(input("Du").value).toBe(monthStartLocal());
      expect(input("Au").value).toBe(todayLocal());
    });

    it("lot 2 : export réussi → confirmation « Fichier « … » créé. »", async () => {
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "AFF-convention-2026-11-14.docx" });
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(convention());
      expect(await screen.findByText("Fichier « AFF-convention-2026-11-14.docx » créé.")).toBeTruthy();
    });

    it("Convention (Word) : exporte kind convention puis télécharge le fichier", async () => {
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "AFF-convention-2026-11-14.docx" });
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(convention());
      await waitFor(() => expect(exportMock.downloadBlob).toHaveBeenCalledWith(blob, "AFF-convention-2026-11-14.docx"));
      expect(exportMock.exportCaseDocx).toHaveBeenCalledWith("case-1", { kind: "convention" });
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("Note d'honoraires (Word) : envoie la période choisie", async () => {
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "note.docx" });
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.change(input("Du"), { target: { value: "2026-10-01" } });
      fireEvent.change(input("Au"), { target: { value: "2026-10-31" } });
      fireEvent.click(note());
      await waitFor(() => expect(exportMock.downloadBlob).toHaveBeenCalledWith(blob, "note.docx"));
      expect(exportMock.exportCaseDocx).toHaveBeenCalledWith("case-1", { kind: "note_honoraires", from: "2026-10-01", to: "2026-10-31" });
    });

    const flatSwitch = () => screen.queryByRole("switch", { name: "Inclure le forfait sur cette note" });
    const base = { case_id: "case-1", success_fee_pct: null, vat_rate_pct: null, signed_at: null, notes: null, updated_at: "x" };

    it("I-4 forfait : interrupteur coché par défaut, envoyé au serveur", async () => {
      agreement = { ...base, mode: "forfait", hourly_rate_cents: null, flat_fee_cents: 120000 };
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "note.docx" });
      renderTab();
      await waitFor(() => expect(flatSwitch()).not.toBeNull());
      expect(flatSwitch()!.getAttribute("aria-checked")).toBe("true");
      expect(screen.getByText("Décochez si le forfait a déjà été facturé.")).toBeTruthy();
      fireEvent.click(note());
      await waitFor(() =>
        expect(exportMock.exportCaseDocx).toHaveBeenCalledWith("case-1", expect.objectContaining({ include_flat_fee: true })),
      );
    });

    it("I-4 mixte : décoché par défaut ; coché → include_flat_fee: true", async () => {
      agreement = { ...base, mode: "mixte", hourly_rate_cents: 20000, flat_fee_cents: 150000 };
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "note.docx" });
      renderTab();
      await waitFor(() => expect(flatSwitch()).not.toBeNull());
      expect(flatSwitch()!.getAttribute("aria-checked")).toBe("false");
      fireEvent.click(note());
      await waitFor(() =>
        expect(exportMock.exportCaseDocx).toHaveBeenLastCalledWith("case-1", expect.objectContaining({ include_flat_fee: false })),
      );
      fireEvent.click(flatSwitch()!);
      await waitFor(() => expect(note().disabled).toBe(false));
      fireEvent.click(note());
      await waitFor(() =>
        expect(exportMock.exportCaseDocx).toHaveBeenLastCalledWith("case-1", expect.objectContaining({ include_flat_fee: true })),
      );
    });

    it("I-4 horaire : pas d'interrupteur, rien d'envoyé", async () => {
      agreement = { ...base, mode: "horaire", hourly_rate_cents: 20000, flat_fee_cents: null };
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      await waitFor(() => expect(input("Taux horaire (€ HT)").value).toBe("200,00"));
      expect(flatSwitch()).toBeNull();
    });

    it("pendant la génération : role=status, boutons désactivés, pas de second appel", async () => {
      let resolve!: (v: { blob: Blob; filename: string }) => void;
      exportMock.exportCaseDocx.mockReturnValue(new Promise((r) => (resolve = r)));
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(note());
      expect((await screen.findByText("Génération du document en cours…")).getAttribute("role")).toBe("status");
      expect(convention().disabled).toBe(true);
      expect(note().disabled).toBe(true);
      fireEvent.click(note());
      expect(exportMock.exportCaseDocx).toHaveBeenCalledTimes(1);
      resolve({ blob, filename: "n.docx" });
      await waitFor(() => expect(note().disabled).toBe(false));
      expect(screen.queryByText("Génération du document en cours…")).toBeNull();
    });

    it("refus du serveur (400) : son message s'affiche en role=alert, aucun téléchargement", async () => {
      exportMock.exportCaseDocx.mockRejectedValue(new ApiError(400, "400 Bad Request", "Aucun temps facturable sur cette période."));
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(note());
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe("Aucun temps facturable sur cette période.");
      expect(exportMock.downloadBlob).not.toHaveBeenCalled();
      expect(note().disabled).toBe(false);
    });

    it("autre échec : message générique en role=alert", async () => {
      exportMock.exportCaseDocx.mockRejectedValue(new ApiError(500, "500 boom"));
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(convention());
      expect((await screen.findByRole("alert")).textContent).toBe("Le document n'a pas pu être généré. Réessayez.");
    });

    it("période invalide (début après fin, ou date vide) : alerte, aucun appel", async () => {
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.change(input("Du"), { target: { value: "2026-11-20" } });
      fireEvent.change(input("Au"), { target: { value: "2026-11-10" } });
      fireEvent.click(note());
      expect((await screen.findByRole("alert")).textContent).toBe("Indiquez une période valide : la date de début ne peut pas suivre la date de fin.");
      fireEvent.change(input("Au"), { target: { value: "" } });
      fireEvent.click(note());
      expect((await screen.findByRole("alert")).textContent).toBe("Indiquez une période valide : la date de début ne peut pas suivre la date de fin.");
      expect(exportMock.exportCaseDocx).not.toHaveBeenCalled();
    });

    it("convention avec un champ à compléter : confirmation avant l'export, comme les autres exports", async () => {
      conventionFill = { text: "Mode : [à compléter : mode d'honoraires].", missing: ["honoraires.mode"] };
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "c.docx" });
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(convention());
      const dialog = await screen.findByRole("alertdialog");
      expect(dialog.textContent).toContain("Des champs restent à compléter");
      expect(dialog.textContent).toContain("1 repère « [à compléter : …] » figure encore dans le texte.");
      expect(exportMock.exportCaseDocx).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Exporter quand même" }));
      await waitFor(() => expect(exportMock.exportCaseDocx).toHaveBeenCalledWith("case-1", { kind: "convention" }));
    });

    it("convention à compléter : « Revenir » n'exporte rien", async () => {
      conventionFill = { text: "[à compléter : mode d'honoraires] [à compléter : taux horaire]", missing: ["honoraires.mode", "honoraires.taux_horaire"] };
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(convention());
      expect((await screen.findByRole("alertdialog")).textContent).toContain("2 repères");
      fireEvent.click(screen.getByRole("button", { name: "Revenir aux honoraires" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(exportMock.exportCaseDocx).not.toHaveBeenCalled();
    });

    it("vérification impossible (remplissage en échec) : l'export part, comme avant", async () => {
      conventionFill = null;
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "c.docx" });
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.click(convention());
      await waitFor(() => expect(exportMock.exportCaseDocx).toHaveBeenCalledWith("case-1", { kind: "convention" }));
    });

    it("la convention s'exporte même si la période est invalide", async () => {
      exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "c.docx" });
      renderTab();
      await screen.findByRole("heading", { name: "Documents" });
      fireEvent.change(input("Au"), { target: { value: "" } });
      fireEvent.click(convention());
      await waitFor(() => expect(exportMock.downloadBlob).toHaveBeenCalled());
    });
  });
});
