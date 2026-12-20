import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { CaseActionsMenu } from "../CaseActionsMenu";
import * as api from "@/lib/api/cases";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("CaseActionsMenu", () => {
  it("opens, calls onEdit, and deletes after confirmation", async () => {
    const del = vi.spyOn(api, "deleteCase").mockResolvedValue({ removed: true });
    const onEdit = vi.fn();
    const onDeleted = vi.fn();
    const { getByLabelText, getByText } = render(
      <CaseActionsMenu caseId="c1" onEdit={onEdit} onDeleted={onDeleted} />,
    );
    fireEvent.click(getByLabelText("Options de l'affaire"));
    fireEvent.click(getByText("Modifier"));
    expect(onEdit).toHaveBeenCalled();

    fireEvent.click(getByLabelText("Options de l'affaire"));
    fireEvent.click(getByText("Supprimer"));
    fireEvent.click(getByText("Confirmer la suppression"));
    await waitFor(() => expect(del).toHaveBeenCalledWith("c1"));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });

  it("le bouton de confirmation garde un texte lisible sur le fond destructive (pas de text-white)", () => {
    const { getByLabelText, getByText } = render(<CaseActionsMenu caseId="c1" onEdit={vi.fn()} />);
    fireEvent.click(getByLabelText("Options de l'affaire"));
    fireEvent.click(getByText("Supprimer"));
    const confirm = getByText("Confirmer la suppression");
    expect(confirm.classList.contains("bg-destructive")).toBe(true);
    expect(confirm.classList.contains("text-destructive-foreground")).toBe(true);
    expect(confirm.classList.contains("text-white")).toBe(false);
  });

  it("re-enables the confirm button when delete fails", async () => {
    vi.spyOn(api, "deleteCase").mockRejectedValue(new Error("network"));
    const { getByLabelText, getByText } = render(<CaseActionsMenu caseId="c1" onEdit={vi.fn()} />);
    fireEvent.click(getByLabelText("Options de l'affaire"));
    fireEvent.click(getByText("Supprimer"));
    fireEvent.click(getByText("Confirmer la suppression"));
    await waitFor(() =>
      expect((getByText("Confirmer la suppression") as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it("« Rédiger depuis un modèle » n'apparaît que si l'action est fournie, et la déclenche", () => {
    const { getByLabelText, queryByText, getByText, rerender } = render(<CaseActionsMenu caseId="c1" onEdit={vi.fn()} />);
    fireEvent.click(getByLabelText("Options de l'affaire"));
    expect(queryByText("Rédiger depuis un modèle")).toBeNull();
    const onDraft = vi.fn();
    rerender(<CaseActionsMenu caseId="c1" onEdit={vi.fn()} onDraftFromTemplate={onDraft} />);
    fireEvent.click(getByText("Rédiger depuis un modèle"));
    expect(onDraft).toHaveBeenCalledTimes(1);
  });
});
