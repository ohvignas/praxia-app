import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { CloseCaseDialog } from "../CloseCaseDialog";
import { ClosedCaseBanner } from "../ClosedCaseBanner";

afterEach(cleanup);

describe("CloseCaseDialog", () => {
  it("champs sans valeur par défaut, aide de conservation, confirmation avec motif et date", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(<CloseCaseDialog open onConfirm={onConfirm} onClose={() => {}} />);
    const reason = screen.getByLabelText("Motif de clôture") as HTMLInputElement;
    const retain = screen.getByLabelText("Conserver le dossier jusqu'au") as HTMLInputElement;
    expect(reason.value).toBe("");
    expect(retain.value).toBe("");
    expect(retain.type).toBe("date");
    expect(screen.getByText("Durée à fixer selon vos obligations de conservation.")).toBeTruthy();

    fireEvent.change(reason, { target: { value: "Jugement rendu" } });
    fireEvent.change(retain, { target: { value: "2031-11-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Clôturer l'affaire" }));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({ closure_reason: "Jugement rendu", retain_until: "2031-11-14" }),
    );
  });

  it("sans saisie : n'envoie ni motif ni date inventés", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(<CloseCaseDialog open onConfirm={onConfirm} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Clôturer l'affaire" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith({}));
  });
});

describe("ClosedCaseBanner", () => {
  it("affiche la clôture, le motif et la conservation en français", () => {
    render(<ClosedCaseBanner closedAt="2026-11-14" reason="Jugement rendu" retainUntil="2031-11-14" />);
    expect(
      screen.getByRole("status").textContent,
    ).toBe("Clôturée le 14 novembre 2026 · Motif : Jugement rendu · Conservation jusqu'au 14 novembre 2031");
  });

  it("omet les parties absentes", () => {
    render(<ClosedCaseBanner closedAt="2026-11-14" reason={null} retainUntil={null} />);
    expect(screen.getByRole("status").textContent).toBe("Clôturée le 14 novembre 2026");
  });
});

describe("CloseCaseDialog — réinitialisation et date minimale", () => {
  it("saisir, annuler, rouvrir : les champs sont vides", () => {
    const { rerender } = render(<CloseCaseDialog open onConfirm={() => {}} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Motif de clôture"), { target: { value: "Transaction" } });
    fireEvent.change(screen.getByLabelText("Conserver le dossier jusqu'au"), { target: { value: "2031-11-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    rerender(<CloseCaseDialog open={false} onConfirm={() => {}} onClose={() => {}} />);
    rerender(<CloseCaseDialog open onConfirm={() => {}} onClose={() => {}} />);
    expect((screen.getByLabelText("Motif de clôture") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Conserver le dossier jusqu'au") as HTMLInputElement).value).toBe("");
  });

  it("la date de conservation a pour minimum le jour local", () => {
    render(<CloseCaseDialog open onConfirm={() => {}} onClose={() => {}} />);
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    expect((screen.getByLabelText("Conserver le dossier jusqu'au") as HTMLInputElement).min).toBe(today);
  });
});
