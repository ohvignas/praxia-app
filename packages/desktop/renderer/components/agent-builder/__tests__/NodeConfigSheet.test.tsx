// packages/desktop/renderer/components/agent-builder/__tests__/NodeConfigSheet.test.tsx
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { NodeConfigSheet } from "../NodeConfigSheet";

afterEach(cleanup);

describe("NodeConfigSheet", () => {
  it("renders fields for the node type and reports edits on save", () => {
    const onSave = vi.fn();
    render(
      <NodeConfigSheet
        open
        node={{ id: "n1", kind: "tool", type: "legifrance", label: "Légifrance", config: { query: "loi 25" } }}
        onSave={onSave}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("Légifrance")).toBeTruthy();
    // Le champ "Recherche" (type text) est rendu via ChipInput (sans association
    // label/for) : on le cible par son placeholder.
    const input = screen.getByPlaceholderText("responsabilité du fait des produits") as HTMLInputElement;
    expect(input.value).toBe("loi 25");
    fireEvent.change(input, { target: { value: "RGPD" } });
    fireEvent.click(screen.getByRole("button", { name: /Appliquer/i }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ query: "RGPD" }));
  });
});
