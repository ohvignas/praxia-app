// Exporters Plan 07 — CSV (fait) + bundle syndic. PDF reporté à plan-07b.
//
// CSV : conforme RFC 4180 (CRLF, double-quote escaping, BOM optionnel).
import type { PrismaClientLike } from "./audit-logger.js";
import type { AuditLogRow } from "./types.js";

export interface ExportPeriod {
  from: Date;
  to: Date;
}

/**
 * Colonnes CSV exportées, dans cet ordre. Stable pour reproductibilité.
 *
 * Exclus volontairement (LOCAL UNIQUEMENT, peut contenir PII en clair) :
 *   - prompt_excerpt, response_excerpt
 *
 * Le hash `prompt_hash` est conservé pour permettre la corrélation sans
 * révéler le contenu.
 */
const CSV_COLUMNS = [
  "id",
  "timestamp",
  "user_id",
  "case_file_id",
  "workspace_id",
  "thread_id",
  "message_id",
  "action_type",
  "llm_model_id",
  "routing_decision",
  "routing_reason",
  "sensitivity_used",
  "status",
  "override_justification",
  "tokens_in",
  "tokens_out",
  "duration_ms",
  "pii_detected_count",
  "pii_blocked_count",
  "prompt_hash",
  "cost_eur",
  "client_version",
  "prev_log_hash",
  "entry_hash",
] as const satisfies readonly (keyof AuditLogRow)[];

/** BOM UTF-8 — ajouté en tête de CSV pour qu'Excel ouvre le fichier correctement. */
const UTF8_BOM = "﻿";

/**
 * Génère un CSV RFC 4180 des entrées d'audit comprises dans `period`.
 */
export async function exportCsv(
  prisma: PrismaClientLike,
  period: ExportPeriod,
  options: { bom?: boolean } = {},
): Promise<string> {
  const all = await prisma.audit_log.findMany({ orderBy: { timestamp: "asc" } });
  const filtered = all.filter((r) => {
    const t = new Date(r.timestamp).getTime();
    return t >= period.from.getTime() && t <= period.to.getTime();
  });

  const lines: string[] = [];
  lines.push(CSV_COLUMNS.join(","));
  for (const row of filtered) {
    lines.push(CSV_COLUMNS.map((col) => csvEscape(row[col])).join(","));
  }

  const body = lines.join("\r\n") + "\r\n";
  return options.bom ? UTF8_BOM + body : body;
}

/**
 * Bundle "réponse syndic" : CSV des actions de la période + rapport d'intégrité
 * (verifyChain) en JSON. Le tout zipé serait l'étape suivante — pour V1 on
 * retourne juste les deux strings.
 */
export interface SyndicExport {
  csv: string;
  integrityReportJson: string;
  generatedAt: string;
}

export async function exportSyndicResponse(
  prisma: PrismaClientLike,
  period: ExportPeriod,
): Promise<SyndicExport> {
  const { verifyChain } = await import("./verify-chain.js");
  const csv = await exportCsv(prisma, period, { bom: true });
  const report = await verifyChain(prisma);
  return {
    csv,
    integrityReportJson: JSON.stringify(report, null, 2),
    generatedAt: new Date().toISOString(),
  };
}

// ============================================================
// CSV helpers
// ============================================================

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s: string;
  if (typeof value === "string") s = value;
  else if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    s = String(value);
  } else if (value instanceof Date) {
    s = value.toISOString();
  } else {
    s = JSON.stringify(value);
  }
  // RFC 4180 : champ entouré de " si contient , " CR ou LF, " échappé en ""
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
