import { describe, it, expect, vi, afterEach } from "vitest";
import { render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TeamRoute } from "../TeamRoute";

afterEach(() => vi.restoreAllMocks());

function renderTeamRoute() {
  const result = render(
    <MemoryRouter>
      <TeamRoute />
    </MemoryRouter>,
  );
  return within(result.container);
}

describe("TeamRoute (real agents backend, no mock)", () => {
  it("renders the page title and a create control", () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), { status: 200 }),
    );
    const q = renderTeamRoute();
    expect(q.getAllByText("Assistants IA").length).toBeGreaterThan(0);
    expect(
      q.getByText("Des assistants spécialisés que vous lancez vous-même sur une affaire."),
    ).toBeTruthy();
    expect(q.queryByText(/\(test\)|arrive bientôt/)).toBeNull();
    expect(q.getByText("Nouvel assistant")).toBeTruthy();
  });
});
