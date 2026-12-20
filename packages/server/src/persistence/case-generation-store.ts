import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

/** Types de génération conservés par affaire. */
export const CASE_GENERATION_KINDS = ["synthesis", "strengths", "financial", "conclusions"] as const;
export type CaseGenerationKind = (typeof CASE_GENERATION_KINDS)[number];

/** Référence de source conservée (jamais la pièce entière). */
export interface CaseGenerationSource {
  n: number;
  type: "document" | "legal";
  label: string;
  documentId?: string;
  page?: string;
  url?: string;
  snippet: string;
}

export interface CaseGeneration {
  kind: CaseGenerationKind;
  content: string;
  sources: CaseGenerationSource[];
  generated_at: string;
  updated_at: string;
}

interface CaseGenerationRow {
  kind: CaseGenerationKind;
  content: string;
  sources: string;
  generated_at: string;
  updated_at: string;
}

function parseSources(raw: string): CaseGenerationSource[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? (value as CaseGenerationSource[]) : [];
  } catch {
    return [];
  }
}

export class SqlCipherCaseGenerationStore {
  constructor(private readonly db: DatabaseType) {}

  list(args: { cabinet_id: string; case_id: string }): CaseGeneration[] {
    const rows = this.db
      .prepare(
        "SELECT kind, content, sources, generated_at, updated_at FROM case_generation WHERE cabinet_id = ? AND case_id = ? ORDER BY kind",
      )
      .all(args.cabinet_id, args.case_id) as CaseGenerationRow[];
    return rows.map((r) => ({ ...r, sources: parseSources(r.sources) }));
  }

  put(input: {
    cabinet_id: string;
    case_id: string;
    kind: CaseGenerationKind;
    content: string;
    sources: CaseGenerationSource[];
    generated_at: string;
  }): CaseGeneration {
    const updated_at = new Date().toISOString();
    const sources = JSON.stringify(input.sources);
    this.db
      .prepare(
        `INSERT INTO case_generation (cabinet_id, case_id, kind, content, sources, generated_at, updated_at)
         VALUES (?,?,?,?,?,?,?)
         ON CONFLICT (cabinet_id, case_id, kind)
         DO UPDATE SET content = excluded.content, sources = excluded.sources,
                       generated_at = excluded.generated_at, updated_at = excluded.updated_at`,
      )
      .run(input.cabinet_id, input.case_id, input.kind, input.content, sources, input.generated_at, updated_at);
    return { kind: input.kind, content: input.content, sources: input.sources, generated_at: input.generated_at, updated_at };
  }
}
