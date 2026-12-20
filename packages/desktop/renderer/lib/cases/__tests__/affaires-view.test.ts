import { describe, it, expect, beforeEach } from "vitest";
import { readAffairesView, writeAffairesView } from "../affaires-view";

describe("affaires-view", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to list", () => {
    expect(readAffairesView()).toBe("list");
  });

  it("persists kanban", () => {
    writeAffairesView("kanban");
    expect(readAffairesView()).toBe("kanban");
    expect(localStorage.getItem("praxia.affaires.view")).toBe("kanban");
  });

  it("ignores garbage", () => {
    localStorage.setItem("praxia.affaires.view", "grid");
    expect(readAffairesView()).toBe("list");
  });
});
