import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { CaseReferenceSection } from "../CaseReferenceSection";
import {
  CASE_REFERENCE_STORAGE_KEY,
  formatCaseReference,
  loadCaseReferenceSettings,
} from "@/lib/cases/case-reference";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("CaseReferenceSection", () => {
  it("shows the default prefix and the next preview", () => {
    render(<CaseReferenceSection />);
    expect((screen.getByLabelText("Préfixe") as HTMLInputElement).value).toBe("AFF");
    const year = new Date().getFullYear();
    expect(screen.getByText(formatCaseReference("AFF", year, 1))).toBeTruthy();
  });

  it("persists prefix and next number", () => {
    render(<CaseReferenceSection />);
    fireEvent.change(screen.getByLabelText("Préfixe"), { target: { value: "DOSS" } });
    fireEvent.change(screen.getByLabelText("Prochain numéro"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(loadCaseReferenceSettings()).toMatchObject({ prefix: "DOSS", next: 12 });
    expect(localStorage.getItem(CASE_REFERENCE_STORAGE_KEY)).toContain("DOSS");
  });
});
