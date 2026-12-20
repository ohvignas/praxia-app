import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

import { BUILTIN_TEMPLATES } from "../api/v1/praxia/templates/builtins.js";
import type { TemplateKind } from "../api/v1/praxia/templates/types.js";

export interface DocumentTemplate {
  id: string;
  cabinet_id: string;
  name: string;
  kind: TemplateKind;
  body: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

type Row = Omit<DocumentTemplate, "is_builtin"> & { is_builtin: number };

const COLUMNS = "id, cabinet_id, name, kind, body, is_builtin, created_at, updated_at";

function fromRow(row: Row): DocumentTemplate {
  return { ...row, is_builtin: row.is_builtin === 1 };
}

export class SqlCipherDocumentTemplateStore {
  constructor(private readonly db: DatabaseType) {}

  /**
   * Insère les modèles intégrés absents du cabinet et rafraîchit le corps de ceux dont la trame a changé
   * (les intégrés ne sont pas éditables : une base existante reçoit ainsi la nouvelle trame).
   * Idempotent : un intégré à jour n'est ni réinséré ni réécrit.
   */
  private ensureBuiltins(cabinetId: string): void {
    const find = this.db.prepare("SELECT id, kind, body FROM document_template WHERE cabinet_id = ? AND is_builtin = 1 AND name = ?");
    const insert = this.db.prepare(`INSERT INTO document_template (${COLUMNS}) VALUES (?,?,?,?,?,1,?,?)`);
    const refresh = this.db.prepare("UPDATE document_template SET kind = ?, body = ?, updated_at = ? WHERE id = ? AND cabinet_id = ? AND is_builtin = 1");
    const now = new Date().toISOString();
    this.db.transaction(() => {
      for (const t of BUILTIN_TEMPLATES) {
        const existing = find.get(cabinetId, t.name) as { id: string; kind: string; body: string } | undefined;
        if (!existing) insert.run(randomUUID(), cabinetId, t.name, t.kind, t.body, now, now);
        else if (existing.body !== t.body || existing.kind !== t.kind) refresh.run(t.kind, t.body, now, existing.id, cabinetId);
      }
    })();
  }

  /** Intégrés d'abord, puis les modèles du cabinet par nom. */
  list(args: { cabinet_id: string }): DocumentTemplate[] {
    this.ensureBuiltins(args.cabinet_id);
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM document_template WHERE cabinet_id = ? ORDER BY is_builtin DESC, name COLLATE NOCASE ASC, id ASC`)
      .all(args.cabinet_id) as Row[];
    return rows.map(fromRow);
  }

  get(args: { id: string; cabinet_id: string }): DocumentTemplate | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM document_template WHERE id = ? AND cabinet_id = ?`)
      .get(args.id, args.cabinet_id) as Row | undefined;
    return row ? fromRow(row) : null;
  }

  create(input: { cabinet_id: string; name: string; kind: TemplateKind; body: string }): DocumentTemplate {
    const now = new Date().toISOString();
    const template: DocumentTemplate = {
      id: randomUUID(),
      cabinet_id: input.cabinet_id,
      name: input.name,
      kind: input.kind,
      body: input.body,
      is_builtin: false,
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(`INSERT INTO document_template (${COLUMNS}) VALUES (?,?,?,?,?,0,?,?)`)
      .run(template.id, template.cabinet_id, template.name, template.kind, template.body, now, now);
    return template;
  }

  /** null si le modèle n'existe pas dans ce cabinet, ou s'il est intégré (jamais modifiable). */
  update(args: {
    id: string;
    cabinet_id: string;
    name?: string | undefined;
    kind?: TemplateKind | undefined;
    body?: string | undefined;
  }): DocumentTemplate | null {
    const current = this.get(args);
    if (!current || current.is_builtin) return null;
    const next: DocumentTemplate = {
      ...current,
      name: args.name ?? current.name,
      kind: args.kind ?? current.kind,
      body: args.body ?? current.body,
      updated_at: new Date().toISOString(),
    };
    this.db
      .prepare("UPDATE document_template SET name = ?, kind = ?, body = ?, updated_at = ? WHERE id = ? AND cabinet_id = ? AND is_builtin = 0")
      .run(next.name, next.kind, next.body, next.updated_at, args.id, args.cabinet_id);
    return next;
  }

  /** false si le modèle n'existe pas dans ce cabinet, ou s'il est intégré (jamais supprimable). */
  delete(args: { id: string; cabinet_id: string }): boolean {
    const res = this.db
      .prepare("DELETE FROM document_template WHERE id = ? AND cabinet_id = ? AND is_builtin = 0")
      .run(args.id, args.cabinet_id);
    return res.changes > 0;
  }
}
