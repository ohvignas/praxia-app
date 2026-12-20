import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { App } from "../App";

describe("App", () => {
  it("renders the app shell with TopBar Praxia brand", () => {
    const { getAllByText } = render(<App />);
    expect(getAllByText(/Praxia/i).length).toBeGreaterThan(0);
  });

  it("renders the neutral Dashboard heading by default (no fake user name)", () => {
    const { getAllByText, queryByText } = render(<App />);
    expect(getAllByText(/Tableau de bord/i).length).toBeGreaterThan(0);
    expect(queryByText(/Bonjour Hélène/i)).toBeNull();
  });

  it("renders all 6 sidebar nav items", () => {
    const { getAllByText } = render(<App />);
    expect(getAllByText("Tableau de bord").length).toBeGreaterThan(0);
    expect(getAllByText("Affaires").length).toBeGreaterThan(0);
    expect(getAllByText("Bibliothèque").length).toBeGreaterThan(0);
    expect(getAllByText("Messages").length).toBeGreaterThan(0);
    expect(getAllByText("Assistants IA").length).toBeGreaterThan(0);
    expect(getAllByText("Réglages").length).toBeGreaterThan(0);
  });
});
