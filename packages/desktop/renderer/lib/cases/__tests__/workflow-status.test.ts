import { describe, it, expect } from "vitest";
import {
  CASE_WORKFLOW_COLUMNS,
  caseWorkflowLabel,
  normalizeCaseWorkflowStatus,
} from "../workflow-status";

describe("case workflow labels", () => {
  it("uses cabinet-native French labels", () => {
    expect(caseWorkflowLabel("intake")).toBe("Ouverture");
    expect(caseWorkflowLabel("active")).toBe("Instruction");
    expect(caseWorkflowLabel("waiting")).toBe("En attente");
    expect(caseWorkflowLabel("hearing")).toBe("Audience");
    expect(caseWorkflowLabel("closed")).toBe("Clôturée");
  });

  it("keeps the five persisted ids in order", () => {
    expect(CASE_WORKFLOW_COLUMNS.map((c) => c.id)).toEqual([
      "intake",
      "active",
      "waiting",
      "hearing",
      "closed",
    ]);
  });

  it("defaults unknown values to active", () => {
    expect(normalizeCaseWorkflowStatus("nope")).toBe("active");
    expect(normalizeCaseWorkflowStatus(undefined)).toBe("active");
  });
});
