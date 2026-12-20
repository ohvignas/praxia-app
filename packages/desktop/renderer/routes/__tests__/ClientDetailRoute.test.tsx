import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, cleanup, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { ClientDetailRoute } from "../ClientDetailRoute";
import { emitClientsChanged } from "@/lib/clients/clients-events";
import { ClientsRoute } from "../ClientsRoute";
import { ClientOverviewTab } from "../client-detail/ClientOverviewTab";
import { ClientAffairesTab } from "../client-detail/ClientAffairesTab";
import { ClientMessagesTab } from "../client-detail/ClientMessagesTab";
import type { ClientDetailResponse } from "@/lib/api/clients";
import type * as ClientsApi from "@/lib/api/clients";
import type * as MailApi from "@/lib/api/mail";
import type * as ApiClient from "@/lib/api/client";
import type * as CasesApi from "@/lib/api/cases";

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof ClientsApi>("@/lib/api/clients");
  return { ...actual, getClient: vi.fn(), updateClient: vi.fn(), listClients: vi.fn() };
});

vi.mock("@/lib/api/profile", () => ({
  getProfile: vi.fn().mockResolvedValue({
    display_name: "Me Exemple",
    barreau: "",
    toque: "",
    specialties: [],
    phone: "",
    email: "",
    updated_at: null,
  }),
}));

vi.mock("@/lib/api/mail", async () => {
  const actual = await vi.importActual<typeof MailApi>("@/lib/api/mail");
  return { ...actual, listThreadsByClient: vi.fn() };
});

vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof CasesApi>("@/lib/api/cases");
  return { ...actual, listCases: vi.fn() };
});

import { getClient, listClients } from "@/lib/api/clients";
import { listThreadsByClient } from "@/lib/api/mail";
import { listCases } from "@/lib/api/cases";

const DETAIL: ClientDetailResponse = {
  client: {
    id: "cl-1",
    cabinet_id: "cab-1",
    name: "Rousseau, Jean",
    kind: "person",
    contact: null,
    phone: null,
    emails: [],
    address_line: null,
    postal_code: null,
    city: null,
    siret: null,
    notes: null,
    kyc_id_type: null,
    kyc_id_reference: null,
    kyc_verified_at: null,
    kyc_verified_by: null,
    kyc_beneficial_owner: null,
    kyc_risk: null,
    kyc_notes: null,
    created_at: "2026-01-15T10:00:00.000Z",
  },
  affaires: [],
};

beforeEach(() => {
  vi.mocked(getClient).mockResolvedValue(DETAIL);
  vi.mocked(listThreadsByClient).mockResolvedValue({ data: [] });
  vi.mocked(listClients).mockResolvedValue({ data: [] });
  vi.mocked(listCases).mockResolvedValue({ data: [], next_cursor: null });
});

afterEach(() => {
  cleanup();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/clients" element={<ClientsRoute />} />
        <Route path="/clients/:id" element={<ClientDetailRoute />}>
          <Route index element={<ClientOverviewTab />} />
          <Route path="affaires" element={<ClientAffairesTab />} />
          <Route path="messages" element={<ClientMessagesTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("ClientDetailRoute", () => {
  it("redirige vers /clients si GET 404", async () => {
    const { ApiError } = await vi.importActual<typeof ApiClient>("@/lib/api/client");
    vi.mocked(getClient).mockRejectedValue(new ApiError(404, "not found"));
    const { queryByRole } = renderAt("/clients/missing");
    await waitFor(() => {
      expect(queryByRole("heading", { name: "Rousseau, Jean" })).toBeNull();
    });
  });

  it("affiche le nom et les 3 onglets", async () => {
    const { findByRole, getByRole } = renderAt("/clients/cl-1");
    expect(await findByRole("heading", { name: "Rousseau, Jean" })).toBeTruthy();
    expect(getByRole("link", { name: "Vue d'ensemble" })).toBeTruthy();
    expect(getByRole("link", { name: "Affaires" })).toBeTruthy();
    expect(getByRole("link", { name: "Messages" })).toBeTruthy();
  });

  it("montre — pour un téléphone vide", async () => {
    const { findByText } = renderAt("/clients/cl-1");
    expect(await findByText("Téléphone")).toBeTruthy();
    expect((await findByText("Téléphone")).closest("div")?.textContent).toMatch(/—/);
  });

  it("la vue d'ensemble porte la fiche d'identification, « Vérifié par » prérempli avec le profil", async () => {
    const { findByText, findByLabelText } = renderAt("/clients/cl-1");
    expect(await findByText("Identité à vérifier")).toBeTruthy();
    await waitFor(async () => expect(((await findByLabelText("Vérifié par")) as HTMLInputElement).value).toBe("Me Exemple"));
  });

  it("empty-state honnête sur /messages sans fil", async () => {
    const { findByText } = renderAt("/clients/cl-1/messages");
    expect(await findByText("Aucun fil lié")).toBeTruthy();
  });
  it("garde l'onglet monté pendant un rechargement", async () => {
    const { findByText, findByRole, queryByTestId, getByText } = renderAt("/clients/cl-1");
    expect(await findByText("Téléphone")).toBeTruthy();
    let resolve!: (d: ClientDetailResponse) => void;
    const pending = new Promise<ClientDetailResponse>((r) => (resolve = r));
    vi.mocked(getClient).mockReturnValueOnce(pending);
    act(() => emitClientsChanged());
    // le rechargement consomme bien la promesse en attente
    await waitFor(() => expect(vi.mocked(getClient).mock.results.some((r) => r.value === pending)).toBe(true));
    expect(queryByTestId("client-detail-skeleton")).toBeNull();
    expect(getByText("Téléphone")).toBeTruthy();
    await act(async () => resolve(DETAIL));
    expect(await findByRole("heading", { name: "Rousseau, Jean" })).toBeTruthy();
  });

  it("n'affiche pas le client précédent pendant le chargement d'un autre client", async () => {
    const DETAIL_B: ClientDetailResponse = { ...DETAIL, client: { ...DETAIL.client, id: "cl-2", name: "Martin, Paul" } };
    let go!: (to: string) => void;
    function Nav() {
      go = useNavigate();
      return null;
    }
    const { findByRole, queryByRole, getByTestId } = render(
      <MemoryRouter initialEntries={["/clients/cl-1"]}>
        <Nav />
        <Routes>
          <Route path="/clients/:id" element={<ClientDetailRoute />}>
            <Route index element={<ClientOverviewTab />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await findByRole("heading", { name: "Rousseau, Jean" })).toBeTruthy();
    let resolve!: (d: ClientDetailResponse) => void;
    vi.mocked(getClient).mockReturnValueOnce(new Promise((r) => (resolve = r)));
    act(() => go("/clients/cl-2"));
    expect(queryByRole("heading", { name: "Rousseau, Jean" })).toBeNull();
    expect(getByTestId("client-detail-skeleton")).toBeTruthy();
    await act(async () => resolve(DETAIL_B));
    expect(await findByRole("heading", { name: "Martin, Paul" })).toBeTruthy();
  });
});
