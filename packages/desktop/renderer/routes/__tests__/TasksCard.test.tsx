import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { TasksCard } from "../case-detail/overview/TasksCard";
import type { UseCaseTasksResult } from "@/hooks/useCaseTasks";

afterEach(cleanup);

function hook(): UseCaseTasksResult & { add: ReturnType<typeof vi.fn> } {
  return {
    tasks: [],
    loading: false,
    error: null,
    add: vi.fn(() => Promise.resolve()),
    toggle: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve()),
  };
}

describe("TasksCard", () => {
  it("échec de l'ajout : message annoncé, la saisie reste en place", async () => {
    const h = hook();
    h.add.mockRejectedValueOnce(new Error("boom"));
    render(<TasksCard tasks={h} />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Appeler le greffe" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("La tâche n'a pas été enregistrée. Réessayez.");
    expect((input as HTMLInputElement).value).toBe("Appeler le greffe");
  });
});
