import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ClientsRoute } from "../ClientsRoute";

const renderRouted = () => render(<MemoryRouter><ClientsRoute /></MemoryRouter>);

afterEach(() => vi.restoreAllMocks());

describe("ClientsRoute", () => {
  it("affiche le titre Clients et la liste", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/v1/clients")) {
          return {
            ok: true,
            json: async () => ({
              data: [
                {
                  id: "cl-1",
                  cabinet_id: "cab-1",
                  name: "Rousseau, Jean",
                  kind: "person",
                  contact: "Me Rousseau",
                  phone: "06 00 00 00 00",
                  emails: ["jean@example.com"],
                  address_line: "1 rue Test",
                  postal_code: "75001",
                  city: "Paris",
                  siret: null,
                  notes: null,
                  created_at: new Date().toISOString(),
                },
              ],
            }),
          };
        }
        if (url.includes("/v1/cases")) {
          return {
            ok: true,
            json: async () => ({
              data: [
                {
                  id: "case-1",
                  reference: "2024/0147",
                  client_name: "Rousseau, Jean",
                  client_id: "cl-1",
                  matter: "Contentieux",
                  sensitivity: "medium",
                  jurisdiction_id: "FR",
                  created_at: new Date().toISOString(),
                  pieces_count: 2,
                },
              ],
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }),
    );

    const { container } = renderRouted();
    expect(within(container).getAllByText("Clients").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByText("Rousseau, Jean")).toBeTruthy());
  });
});
