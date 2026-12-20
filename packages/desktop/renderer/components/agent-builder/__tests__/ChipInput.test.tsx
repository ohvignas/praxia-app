// packages/desktop/renderer/components/agent-builder/__tests__/ChipInput.test.tsx
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { ChipInput } from "../ChipInput";

afterEach(cleanup);
const sources = [{ nodeId: "o1", label: "Légifrance", fields: ["results", "count"] }];

describe("ChipInput", () => {
  it("renders a friendly preview pill for an existing ref", () => {
    render(<ChipInput value="Voici {{$:o1:count}}" sources={sources} onChange={() => {}} multiline />);
    expect(screen.getByText(/Légifrance · count/)).toBeTruthy();
  });
  it("inserts a data ref via the picker", () => {
    const onChange = vi.fn();
    render(<ChipInput value="Voici " sources={sources} onChange={onChange} multiline />);
    fireEvent.click(screen.getByRole("button", { name: /Insérer une donnée/i }));
    fireEvent.click(screen.getByText("count"));
    expect(onChange).toHaveBeenCalledWith("Voici {{$:o1:count}}");
  });
  it("tells the user to run a test when no sources have fields", () => {
    render(<ChipInput value="" sources={[{ nodeId: "o1", label: "Légifrance", fields: [] }]} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Insérer une donnée/i }));
    expect(screen.getByText(/Lance un test/i)).toBeTruthy();
  });
});
