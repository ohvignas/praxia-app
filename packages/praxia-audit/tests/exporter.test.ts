import { describe, expect, it } from "vitest";

import { AuditLogger } from "../src/audit-logger.js";
import { exportCsv, exportSyndicResponse } from "../src/exporter.js";

import { makeMockPrisma } from "./_mock-prisma.js";

describe("exportCsv", () => {
  it("emits a header line + one row per entry, CRLF terminated", async () => {
    const { prisma } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await logger.log({ user_id: 1, action_type: "chat", tokens_in: 10, tokens_out: 20 });

    const csv = await exportCsv(prisma, { from: new Date(0), to: new Date() });

    const lines = csv.split("\r\n").filter((l) => l.length > 0);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("id");
    expect(lines[0]).toContain("entry_hash");
    expect(lines[1]).toContain("chat");
  });

  it("escapes commas, quotes, newlines per RFC 4180", async () => {
    const { prisma } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await logger.log({
      user_id: 1,
      action_type: "config_change",
      override_justification: 'Comma, quote "x", linebreak\n',
    });
    const csv = await exportCsv(prisma, { from: new Date(0), to: new Date() });
    expect(csv).toContain('"Comma, quote ""x"", linebreak');
  });

  it("filters by period — entries outside [from, to] are excluded", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await logger.log({ action_type: "chat" });
    await logger.log({ action_type: "config_change" });
    rows[1]!.timestamp = "2030-01-01T00:00:00.000Z";

    const csv = await exportCsv(prisma, {
      from: new Date("2026-01-01"),
      to: new Date("2026-12-31"),
    });
    const dataLines = csv.split("\r\n").filter((l) => l && !l.startsWith("id,"));
    expect(dataLines).toHaveLength(1);
    expect(dataLines[0]).toContain("chat");
  });

  it("prepends UTF-8 BOM when option requested", async () => {
    const { prisma } = makeMockPrisma();
    const csv = await exportCsv(prisma, { from: new Date(0), to: new Date() }, { bom: true });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it("returns header-only when no rows match", async () => {
    const { prisma } = makeMockPrisma();
    const csv = await exportCsv(prisma, { from: new Date(0), to: new Date() });
    const lines = csv.split("\r\n").filter((l) => l.length > 0);
    expect(lines).toHaveLength(1);
  });
});

describe("exportSyndicResponse", () => {
  it("returns CSV (with BOM) + integrity report + ISO timestamp", async () => {
    const { prisma } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await logger.log({ action_type: "chat" });

    const bundle = await exportSyndicResponse(prisma, {
      from: new Date(0),
      to: new Date(),
    });

    expect(bundle.csv.charCodeAt(0)).toBe(0xfeff);
    expect(bundle.csv).toContain("chat");
    const report = JSON.parse(bundle.integrityReportJson) as { ok: boolean; checked: number };
    expect(report.ok).toBe(true);
    expect(report.checked).toBe(1);
    expect(bundle.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("reports ok=false in the bundle when the chain has been tampered", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await logger.log({ action_type: "chat" });
    await logger.log({ action_type: "config_change" });

    rows[0]!.tokens_in = 999;

    const bundle = await exportSyndicResponse(prisma, {
      from: new Date(0),
      to: new Date(),
    });
    const report = JSON.parse(bundle.integrityReportJson) as { ok: boolean };
    expect(report.ok).toBe(false);
  });
});
