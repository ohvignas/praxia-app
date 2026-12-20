import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import { TestRunPanel } from "../TestRunPanel";

afterEach(cleanup);

describe("TestRunPanel", () => {
  it("renders live steps with status and an error", () => {
    render(<TestRunPanel onClose={() => {}} running={false} events={[
      { type: "node-start", nodeId: "t", label: "Cron" },
      { type: "node-done", nodeId: "t", label: "Cron", output: { fired: true } },
      { type: "node-error", nodeId: "o", label: "Notif", error: "boom" },
      { type: "run-done", status: "error" },
    ]} />);
    expect(screen.getAllByText("Cron").length).toBeGreaterThan(0);
    expect(screen.getByText(/boom/)).toBeTruthy();
    expect(screen.getByText(/Échec|erreur/i)).toBeTruthy();
  });

  it("shows a human summary by default and raw JSON under a toggle", () => {
    render(<TestRunPanel onClose={() => {}} running={false} events={[
      { type: "node-done", nodeId: "o1", label: "Légifrance", output: { results: [{ titre: "a" }, { titre: "b" }] } },
      { type: "run-done", status: "success" },
    ]} />);
    expect(screen.getByText(/2 résultats trouvés/)).toBeTruthy();
    expect(screen.queryByText(/"titre"/)).toBeNull(); // JSON masqué par défaut
    fireEvent.click(screen.getByRole("button", { name: /Avancé/i }));
    expect(screen.getByText(/"titre"/)).toBeTruthy();
  });
});
