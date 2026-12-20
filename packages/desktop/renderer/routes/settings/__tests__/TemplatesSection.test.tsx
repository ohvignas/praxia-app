import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TemplatesSection } from "../TemplatesSection";

type Tpl = {
  id: string;
  name: string;
  kind: "courrier" | "acte" | "convention";
  body: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
};
const mk = (over: Partial<Tpl> & { id: string; name: string }): Tpl => ({
  kind: "courrier",
  body: "",
  is_builtin: false,
  created_at: "2026-11-01T10:00:00.000Z",
  updated_at: "2026-11-01T10:00:00.000Z",
  ...over,
});

let templates: Tpl[];
let failMutations = false;
const calls: Array<{ method: string; path: string; body: Record<string, unknown> | undefined }> = [];

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    apiFetch: vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ method, path, body });
      if (method === "GET") return Promise.resolve({ data: templates });
      if (failMutations) return Promise.reject(new actual.ApiError(500, "boom"));
      if (method === "POST") {
        const t = mk({
          id: `n${templates.length + 1}`,
          name: String(body?.name),
          kind: body?.kind as Tpl["kind"],
          body: String(body?.body),
        });
        templates = [...templates, t];
        return Promise.resolve(t);
      }
      const id = decodeURIComponent(path.split("/").pop()!);
      if (method === "PATCH") {
        templates = templates.map((t) => (t.id === id ? { ...t, ...(body as Partial<Tpl>) } : t));
        return Promise.resolve(templates.find((t) => t.id === id));
      }
      templates = templates.filter((t) => t.id !== id);
      return Promise.resolve({ deleted: true });
    }),
  };
});

const mutations = () => calls.filter((c) => c.method !== "GET");

describe("TemplatesSection", () => {
  beforeEach(() => {
    templates = [
      mk({ id: "b1", name: "Courrier au client", is_builtin: true, body: "Corps intégré" }),
      mk({ id: "m1", name: "Ma relance", kind: "acte", body: "Corps perso" }),
    ];
    failMutations = false;
    calls.length = 0;
  });
  afterEach(() => cleanup());

  it("liste les modèles ; l'intégré est marqué « Modèle intégré » et n'a que « Dupliquer »", async () => {
    render(<TemplatesSection />);
    const list = await screen.findByRole("list", { name: "Modèles de documents" });
    const [builtin, custom] = within(list).getAllByRole("listitem");
    expect(within(builtin!).getByText("Courrier au client")).toBeTruthy();
    expect(within(builtin!).getByText("Modèle intégré")).toBeTruthy();
    expect(within(builtin!).getByRole("button", { name: "Dupliquer Courrier au client" })).toBeTruthy();
    expect(within(builtin!).queryByRole("button", { name: /Modifier|Supprimer/ })).toBeNull();
    expect(within(custom!).getByText("Acte")).toBeTruthy();
    expect(within(custom!).queryByText("Modèle intégré")).toBeNull();
    expect(within(custom!).getByRole("button", { name: "Modifier Ma relance" })).toBeTruthy();
    expect(within(custom!).getByRole("button", { name: "Supprimer Ma relance" })).toBeTruthy();
    expect(within(custom!).queryByRole("button", { name: /Dupliquer/ })).toBeNull();
  });

  it("« Nouveau modèle » : nom obligatoire, puis création avec type et texte", async () => {
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau modèle" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    expect(within(dialog).getByText("Donnez un nom au modèle.")).toBeTruthy();
    expect(mutations()).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText(/Nom/), { target: { value: "  Convention perso  " } });
    fireEvent.change(within(dialog).getByLabelText("Type"), { target: { value: "convention" } });
    fireEvent.change(within(dialog).getByLabelText("Texte du modèle"), { target: { value: "Entre {{client.nom}}" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0]).toMatchObject({
      method: "POST",
      path: "/v1/templates",
      body: { name: "Convention perso", kind: "convention", body: "Entre {{client.nom}}" },
    });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Modèle enregistré."));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText("Convention perso")).toBeTruthy();
  });

  it("l'éditeur liste les champs disponibles avec leur libellé", async () => {
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau modèle" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("{{client.nom}}")).toBeTruthy();
    expect(within(dialog).getByText(/Partie adverse/)).toBeTruthy();
  });

  it("« Modifier » : champs préremplis, PATCH avec les valeurs modifiées", async () => {
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifier Ma relance" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText(/Nom/) as HTMLInputElement).value).toBe("Ma relance");
    expect((within(dialog).getByLabelText("Type") as HTMLSelectElement).value).toBe("acte");
    expect((within(dialog).getByLabelText("Texte du modèle") as HTMLTextAreaElement).value).toBe("Corps perso");
    fireEvent.change(within(dialog).getByLabelText("Texte du modèle"), { target: { value: "Nouveau corps" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0]).toMatchObject({
      method: "PATCH",
      path: "/v1/templates/m1",
      body: { name: "Ma relance", kind: "acte", body: "Nouveau corps" },
    });
  });

  it("enregistrement en échec → role=alert, la fenêtre reste ouverte avec le texte saisi", async () => {
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifier Ma relance" }));
    const dialog = await screen.findByRole("dialog");
    failMutations = true;
    fireEvent.change(within(dialog).getByLabelText("Texte du modèle"), { target: { value: "Texte non perdu" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toBe("Le modèle n'a pas pu être enregistré. Réessayez.");
    expect((within(dialog).getByLabelText("Texte du modèle") as HTMLTextAreaElement).value).toBe("Texte non perdu");
  });

  it("« Dupliquer » un intégré : crée « … (copie) » du même type et texte, puis ouvre la copie dans l'éditeur", async () => {
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Dupliquer Courrier au client" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0]).toMatchObject({
      method: "POST",
      body: { name: "Courrier au client (copie)", kind: "courrier", body: "Corps intégré" },
    });
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText(/Nom/) as HTMLInputElement).value).toBe("Courrier au client (copie)");
    expect(within(dialog).getByText("Modifier le modèle")).toBeTruthy();
  });

  it("duplication d'un nom de 120 caractères : le nom de la copie reste dans la limite", async () => {
    templates = [mk({ id: "b1", name: "A".repeat(120), is_builtin: true })];
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: /^Dupliquer/ }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    const name = String(mutations()[0]?.body?.name);
    expect(name.length).toBeLessThanOrEqual(120);
    expect(name.endsWith(" (copie)")).toBe(true);
  });

  it("duplication en échec → role=alert", async () => {
    failMutations = true;
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Dupliquer Courrier au client" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Le modèle n'a pas pu être dupliqué. Réessayez.");
  });

  it("« Supprimer » demande confirmation ; annuler ne supprime rien, confirmer supprime", async () => {
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Supprimer Ma relance" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Supprimer ce modèle ?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(mutations()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Supprimer Ma relance" }));
    const again = await screen.findByRole("dialog");
    fireEvent.click(within(again).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0]).toMatchObject({ method: "DELETE", path: "/v1/templates/m1" });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Modèle supprimé."));
    await waitFor(() => expect(screen.queryByText("Ma relance")).toBeNull());
  });

  it("suppression en échec → alerte dans la fenêtre, le modèle reste", async () => {
    render(<TemplatesSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Supprimer Ma relance" }));
    const dialog = await screen.findByRole("dialog");
    failMutations = true;
    fireEvent.click(within(dialog).getByRole("button", { name: "Supprimer" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toBe("Le modèle n'a pas pu être supprimé. Réessayez.");
    expect(screen.getAllByText("Ma relance").length).toBeGreaterThan(0);
  });

  it("liste indisponible → alerte", async () => {
    const client = await import("@/lib/api/client");
    vi.mocked(client.apiFetch).mockRejectedValueOnce(new Error("boom"));
    render(<TemplatesSection />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Les modèles n'ont pas pu être chargés. Réessayez dans un instant.");
  });
});
