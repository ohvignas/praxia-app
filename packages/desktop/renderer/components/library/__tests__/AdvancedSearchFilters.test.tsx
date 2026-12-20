import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { AdvancedSearchFilters, EMPTY_FILTERS } from "../AdvancedSearchFilters";

afterEach(() => cleanup());

describe("AdvancedSearchFilters", () => {
  it("toggle d'une source remonte sourceKinds", () => {
    const onChange = vi.fn();
    const { getByRole } = render(<AdvancedSearchFilters value={EMPTY_FILTERS} onChange={onChange} />);
    fireEvent.click(getByRole("button", { name: "Codes & lois" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ sourceKinds: ["statute"] }));
  });

  it("dé-toggle d'une source active la retire", () => {
    const onChange = vi.fn();
    const { getByRole } = render(
      <AdvancedSearchFilters value={{ ...EMPTY_FILTERS, sourceKinds: ["statute"] }} onChange={onChange} />,
    );
    fireEvent.click(getByRole("button", { name: "Codes & lois" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ sourceKinds: [] }));
  });

  it("en ligne : les facettes de source et « code ou titre » sont masqués, les dates restent", () => {
    const { queryByRole, queryByLabelText, container } = render(<AdvancedSearchFilters value={EMPTY_FILTERS} onChange={vi.fn()} online />);
    expect(queryByRole("button", { name: "Codes & lois" })).toBeNull();
    expect(queryByLabelText("Code ou titre")).toBeNull();
    expect(container.querySelectorAll("input[type='date']").length).toBe(2);
    // « En vigueur uniquement » : masquée en ligne (le serveur écarte déjà les normes hors vigueur), avec une phrase qui le dit.
    expect(queryByLabelText("En vigueur uniquement")).toBeNull();
    expect(container.textContent).toContain("les normes qui ne sont plus en vigueur aujourd'hui ne sont pas proposées");
  });

  it("saisie du code/titre remonte codeTitle", () => {
    const onChange = vi.fn();
    const { getByLabelText } = render(<AdvancedSearchFilters value={EMPTY_FILTERS} onChange={onChange} />);
    fireEvent.change(getByLabelText("Code ou titre"), { target: { value: "Code du travail" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ codeTitle: "Code du travail" }));
  });

  it("saisie des dates remonte fromDate/toDate", () => {
    const onChange = vi.fn();
    const { getByLabelText } = render(<AdvancedSearchFilters value={EMPTY_FILTERS} onChange={onChange} />);
    fireEvent.change(getByLabelText("Du"), { target: { value: "2020-01-01" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ fromDate: "2020-01-01" }));
    fireEvent.change(getByLabelText("Au"), { target: { value: "2024-12-31" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ toDate: "2024-12-31" }));
  });

  it("checkbox « En vigueur uniquement » remonte inForceOnly", () => {
    const onChange = vi.fn();
    const { getByLabelText } = render(<AdvancedSearchFilters value={EMPTY_FILTERS} onChange={onChange} />);
    fireEvent.click(getByLabelText("En vigueur uniquement"));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ inForceOnly: true }));
  });
});
