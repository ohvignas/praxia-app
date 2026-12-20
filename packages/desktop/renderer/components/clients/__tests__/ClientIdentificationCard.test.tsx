import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ClientDto } from "@/lib/api/clients";
import type * as ClientsApi from "@/lib/api/clients";
import { ClientIdentificationCard } from "../ClientIdentificationCard";
import { ClientIdentityBadge } from "../ClientIdentityBadge";

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof ClientsApi>("@/lib/api/clients");
  return { ...actual, updateClient: vi.fn(), getClient: vi.fn() };
});
import { getClient, updateClient } from "@/lib/api/clients";

const PERSON: ClientDto = {
  id: "cl-1",
  cabinet_id: "cab-1",
  name: "Martin, Claire",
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
};
const COMPANY: ClientDto = { ...PERSON, id: "cl-2", name: "SAS Exemple", kind: "company" };

beforeEach(() => {
  vi.mocked(updateClient).mockImplementation((_id, patch) =>
    Promise.resolve({ ...PERSON, ...(patch as Partial<ClientDto>) } as ClientDto),
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ClientIdentificationCard", () => {
  it("client non vérifié : badge « Identité à vérifier » et description sans règle ni durée", () => {
    render(<ClientIdentificationCard client={PERSON} />);
    expect(screen.getByText("Identité à vérifier")).toBeTruthy();
    expect(screen.getByText("Pièces vérifiées pour identifier votre client.")).toBeTruthy();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/conserv|\bans?\b|article|obligation|délai|durée/i);
  });

  it("client vérifié : badge « Identité vérifiée le 14 novembre 2026 »", () => {
    render(<ClientIdentificationCard client={{ ...PERSON, kyc_verified_at: "2026-11-14" }} />);
    expect(screen.getByText("Identité vérifiée le 14 novembre 2026")).toBeTruthy();
    expect(screen.queryByText("Identité à vérifier")).toBeNull();
  });

  it("le premier du mois s'écrit « 1er »", () => {
    render(<ClientIdentificationCard client={{ ...PERSON, kyc_verified_at: "2026-12-01" }} />);
    expect(screen.getByText("Identité vérifiée le 1er décembre 2026")).toBeTruthy();
  });

  it("« Bénéficiaire effectif » n'apparaît que pour une personne morale", () => {
    const { unmount } = render(<ClientIdentificationCard client={PERSON} />);
    expect(screen.queryByLabelText("Bénéficiaire effectif")).toBeNull();
    unmount();
    render(<ClientIdentificationCard client={COMPANY} />);
    expect(screen.getByLabelText("Bénéficiaire effectif")).toBeTruthy();
  });

  it("« Extrait Kbis » n'est proposé qu'à une personne morale", () => {
    const { unmount } = render(<ClientIdentificationCard client={PERSON} />);
    expect(screen.queryByRole("button", { name: "Extrait Kbis" })).toBeNull();
    unmount();
    render(<ClientIdentificationCard client={COMPANY} />);
    expect(screen.getByRole("button", { name: "Extrait Kbis" })).toBeTruthy();
  });

  it("enregistre la fiche : requête, message « Enregistré » et badge mis à jour", async () => {
    const onSaved = vi.fn();
    render(<ClientIdentificationCard client={PERSON} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole("button", { name: "Carte nationale d'identité" }));
    fireEvent.change(screen.getByLabelText("Référence de la pièce"), { target: { value: "XX-0000-TEST" } });
    fireEvent.change(screen.getByLabelText("Date de vérification"), { target: { value: "2026-11-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Normal" }));
    expect(screen.getByRole("button", { name: "Normal" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Enregistré"));
    expect(updateClient).toHaveBeenCalledWith("cl-1", {
      kyc_id_type: "Carte nationale d'identité",
      kyc_id_reference: "XX-0000-TEST",
      kyc_verified_at: "2026-11-14",
      kyc_verified_by: "",
      kyc_risk: "normal",
      kyc_notes: "",
    });
    expect(screen.getByText("Identité vérifiée le 14 novembre 2026")).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });

  it("mineur 72 : date de vérification bornée à aujourd'hui ; date future refusée sans enregistrer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 14, 23, 30));
    try {
      render(<ClientIdentificationCard client={PERSON} />);
      const field = screen.getByLabelText("Date de vérification") as HTMLInputElement;
      expect(field.max).toBe("2026-11-14");
      fireEvent.change(field, { target: { value: "2062-12-14" } });
      fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
      const error = screen.getByText("La date de vérification ne peut pas être postérieure à aujourd'hui.");
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(field.getAttribute("aria-describedby")).toBe(error.id);
      expect(updateClient).not.toHaveBeenCalled();
      fireEvent.change(field, { target: { value: "2026-11-14" } });
      expect(screen.queryByText("La date de vérification ne peut pas être postérieure à aujourd'hui.")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("« Autre » ouvre un champ libre pour le type de pièce", async () => {
    render(<ClientIdentificationCard client={PERSON} />);
    fireEvent.click(screen.getByRole("button", { name: "Autre" }));
    fireEvent.change(screen.getByLabelText("Type de pièce (précisez)"), { target: { value: "Permis de conduire" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(updateClient).toHaveBeenCalled());
    expect(vi.mocked(updateClient).mock.calls[0]?.[1]).toMatchObject({ kyc_id_type: "Permis de conduire" });
  });

  it("un type de pièce enregistré hors liste est relu dans « Autre »", () => {
    render(<ClientIdentificationCard client={{ ...PERSON, kyc_id_type: "Permis de conduire" }} />);
    expect((screen.getByLabelText("Type de pièce (précisez)") as HTMLInputElement).value).toBe("Permis de conduire");
  });

  it("« Vérifié par » est prérempli avec le nom du profil, et reste modifiable", async () => {
    render(<ClientIdentificationCard client={PERSON} defaultVerifiedBy="Me Exemple" />);
    const field = screen.getByLabelText("Vérifié par") as HTMLInputElement;
    expect(field.value).toBe("Me Exemple");
    fireEvent.change(field, { target: { value: "Me Autre" } });
    fireEvent.change(screen.getByLabelText("Date de vérification"), { target: { value: "2026-11-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(updateClient).toHaveBeenCalled());
    expect(vi.mocked(updateClient).mock.calls[0]?.[1]).toMatchObject({ kyc_verified_by: "Me Autre" });
  });

  it("sans date de vérification, « Vérifié par » n'est pas enregistré (null), même prérempli", async () => {
    render(<ClientIdentificationCard client={PERSON} defaultVerifiedBy="Me Exemple" />);
    fireEvent.change(screen.getByLabelText("Notes d'identification"), { target: { value: "Pièce à demander" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(updateClient).toHaveBeenCalled());
    expect(vi.mocked(updateClient).mock.calls[0]?.[1]).toMatchObject({
      kyc_verified_by: null,
      kyc_notes: "Pièce à demander",
    });
  });

  it("une fiche déjà vérifiée sans nom n'est pas préremplie avec le profil", async () => {
    render(
      <ClientIdentificationCard client={{ ...PERSON, kyc_verified_at: "2026-11-14" }} defaultVerifiedBy="Me Exemple" />,
    );
    expect((screen.getByLabelText("Vérifié par") as HTMLInputElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(updateClient).toHaveBeenCalled());
    expect(vi.mocked(updateClient).mock.calls[0]?.[1]).toMatchObject({ kyc_verified_by: "" });
  });

  it("« Aujourd'hui » remplit la date de vérification", () => {
    render(<ClientIdentificationCard client={PERSON} />);
    fireEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    expect((screen.getByLabelText("Date de vérification") as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("échec d'enregistrement : message d'erreur en role=alert, pas de « Enregistré »", async () => {
    vi.mocked(updateClient).mockRejectedValueOnce(new Error("boom"));
    render(<ClientIdentificationCard client={PERSON} />);
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("L'identification n'a pas pu être enregistrée. Réessayez."),
    );
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("ClientIdentityBadge", () => {
  const detail = (client: Partial<ClientDto>) => ({ client: { ...PERSON, ...client }, affaires: [] });

  it("client non vérifié : badge « Identité à vérifier »", async () => {
    vi.mocked(getClient).mockResolvedValue(detail({}));
    render(<ClientIdentityBadge clientId="cl-1" />);
    await waitFor(() => expect(screen.getByText("Identité à vérifier")).toBeTruthy());
  });

  it("client vérifié : aucun badge", async () => {
    vi.mocked(getClient).mockResolvedValue(detail({ kyc_verified_at: "2026-11-14" }));
    const { container } = render(<ClientIdentityBadge clientId="cl-1" />);
    await waitFor(() => expect(getClient).toHaveBeenCalledWith("cl-1"));
    expect(container.textContent).toBe("");
  });

  it("sans client lié : rien, et aucune requête", () => {
    const { container } = render(<ClientIdentityBadge clientId={null} />);
    expect(container.textContent).toBe("");
    expect(getClient).not.toHaveBeenCalled();
  });

  it("client illisible : rien", async () => {
    vi.mocked(getClient).mockRejectedValue(new Error("x"));
    const { container } = render(<ClientIdentityBadge clientId="cl-1" />);
    await waitFor(() => expect(getClient).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
