import { describe, it, expect } from "vitest";
import { makeMemoryNotificationStore } from "./_fixtures.js";
import { emitIngestionNotification } from "../../src/api/v1/praxia/notifications/emit.js";

describe("ingestion (pièce indexée) notification trigger", () => {
  it("creates a system info notification when a document is indexed", () => {
    const n = makeMemoryNotificationStore("cab-1");
    emitIngestionNotification(n, { cabinet_id: "cab-1", caseId: "c1", caseReference: "AFF-2026-0001", originalName: "Contrat.pdf", documentId: "d1", status: "indexed" });
    const list = n.list({ cabinet_id: "cab-1" });
    expect(list).toHaveLength(1);
    expect(list[0]?.type).toBe("system");
    expect(list[0]?.severity).toBe("info");
    expect(list[0]?.action_url).toBe("#/cases/c1/pieces");
    expect(list[0]?.title).toBe("Contrat.pdf est prête");
    expect(list[0]?.body).toBe("Affaire AFF-2026-0001 · l'assistant peut maintenant la lire.");
  });

  it("creates a warning notification on failed ingestion", () => {
    const n = makeMemoryNotificationStore("cab-1");
    emitIngestionNotification(n, { cabinet_id: "cab-1", caseId: "c1", caseReference: "AFF-2026-0001", originalName: "Contrat.pdf", documentId: "d2", status: "failed" });
    const [item] = n.list({ cabinet_id: "cab-1" });
    expect(item?.severity).toBe("warning");
    expect(item?.title).toBe("Contrat.pdf : lecture impossible");
    expect(item?.body).toBe("Affaire AFF-2026-0001 · Réessayez depuis l'onglet Pièces.");
  });

  it("pièce indexée sans texte lisible : avertissement, jamais « est prête »", () => {
    const n = makeMemoryNotificationStore("cab-1");
    emitIngestionNotification(n, { cabinet_id: "cab-1", caseId: "c1", caseReference: "AFF-2026-0001", originalName: "Scan.pdf", documentId: "d4", status: "indexed", emptyText: true });
    const [item] = n.list({ cabinet_id: "cab-1" });
    expect(item?.severity).toBe("warning");
    expect(item?.title).toBe("Scan.pdf : aucun texte lisible");
    expect(item?.body).toBe("Affaire AFF-2026-0001 · document scanné ? L'assistant ne peut pas le lire.");
    expect(item?.title).not.toContain("prête");
  });

  it("ignores intermediate statuses and dedupes per document", () => {
    const n = makeMemoryNotificationStore("cab-1");
    emitIngestionNotification(n, { cabinet_id: "cab-1", caseId: "c1", caseReference: "AFF-2026-0001", originalName: "Contrat.pdf", documentId: "d3", status: "converting" });
    emitIngestionNotification(n, { cabinet_id: "cab-1", caseId: "c1", caseReference: "AFF-2026-0001", originalName: "Contrat.pdf", documentId: "d3", status: "indexing" });
    expect(n.list({ cabinet_id: "cab-1" })).toHaveLength(0);
    emitIngestionNotification(n, { cabinet_id: "cab-1", caseId: "c1", caseReference: "AFF-2026-0001", originalName: "Contrat.pdf", documentId: "d3", status: "indexed" });
    emitIngestionNotification(n, { cabinet_id: "cab-1", caseId: "c1", caseReference: "AFF-2026-0001", originalName: "Contrat.pdf", documentId: "d3", status: "indexed" });
    expect(n.list({ cabinet_id: "cab-1" })).toHaveLength(1);
  });

  it("is a no-op (no throw) when the store is null", () => {
    expect(() => emitIngestionNotification(null, { cabinet_id: "cab-1", caseId: "c", caseReference: "AFF-1", originalName: "a.pdf", documentId: "d", status: "indexed" })).not.toThrow();
  });
});
