import { vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import type {
  PraxiaHandlerContext,
  PraxiaIdentity,
} from "../../src/api/v1/praxia/context.js";
import type {
  AgentRunStartedResponse,
  AgentSummary,
  CaseSummary,
  HealthResponse,
  ScoreResponse,
} from "../../src/api/v1/praxia/types.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { MailStore } from "../../src/persistence/mail-store.js";
import { NotificationStore } from "../../src/persistence/notification-store.js";
import type { MailProvider } from "../../src/email/provider.js";

export const fakeMailProvider: MailProvider = {
  verify: () => Promise.resolve(true),
  listFolders: () => Promise.resolve([{ remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 1 }]),
  listThreads: () => Promise.resolve([{ remote_id: "T1", subject: "RE : Mémoire", snippet: "Maître…", last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: false }]),
  getMessages: () => Promise.resolve([{ remote_id: "M1", from_name: "Me Berger", from_addr: "a@x.fr", to_addrs: ["h@b.fr"], cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: "<p>hi</p>", body_text: "hi", seen: false, attachments: [{ remote_id: "att-1", filename: "piece.pdf", mime: "application/pdf", size: 15, content: null }] }]),
  send: () => Promise.resolve(),
  fetchAttachment: () => Promise.resolve(Buffer.from("contenu-pj-test")),
};

// MailStore SQLCipher en mémoire pré-seedé avec le cabinet de l'identité.
// On seed aussi le dossier SAMPLE_CASE pour satisfaire la FK mail_thread.case_id
// (le mock ctx.cases.get retourne SAMPLE_CASE pour ce même id).
export function makeMemoryMailStore(cabinetId = "cab-1"): MailStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES (?, 'Test', 0, '2026-01-01T00:00:00.000Z')").run(cabinetId);
  db.prepare(
    `INSERT INTO client (id, cabinet_id, name, kind, contact, phone, emails, is_seed, created_at)
     VALUES ('00000000-cccc-cccc-cccc-000000000001', ?, 'Client Test', 'person', NULL, NULL, '[]', 0, '2026-05-19T10:00:00.000Z')`,
  ).run(cabinetId);
  db.prepare("INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?, ?, '00000000-cccc-cccc-cccc-000000000001', 'DUP-2026-001', 'Client Test', 'Affaire Test', 'medium', 1, 0, '2026-05-19T10:00:00.000Z')").run(SAMPLE_CASE.id, cabinetId);
  return new MailStore(db);
}

export function makeMemoryNotificationStore(cabinetId = "cab-1"): NotificationStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES (?, 'Test', 0, '2026-01-01T00:00:00.000Z')").run(cabinetId);
  return new NotificationStore(db);
}

const SAMPLE_CASE: CaseSummary = {
  id: "00000000-aaaa-aaaa-aaaa-000000000001",
  client_id: "00000000-cccc-cccc-cccc-000000000001",
  reference: "DUP-2026-001",
  client_name: "Client Test",
  matter: "Affaire Test",
  sensitivity: "medium",
  jurisdiction_id: "FR",
  client_role: null,
  opposing_party: null,
  court: null,
  opposing_counsel: null,
  closed_at: null,
  closure_reason: null,
  retain_until: null,
  conflict_checked_at: null,
  conflict_hits: null,
  workflow_status: "intake",
  created_at: "2026-05-19T10:00:00.000Z",
  pieces_count: 0,
};

const SAMPLE_AGENT: AgentSummary = {
  id: "00000000-bbbb-bbbb-bbbb-000000000001",
  slug: "redacteur",
  name: "Rédacteur",
  active: true,
  last_run_at: null,
};

const SAMPLE_SCORE: ScoreResponse = {
  score: 87,
  computed_at: "2026-05-19T10:00:00.000Z",
  period: "month",
  breakdown: { local_share: 90, audit_completeness: 100 },
};

const HEALTH_OK: HealthResponse = {
  status: "ok",
  checks: [{ name: "ollama", status: "ok" }, { name: "db", status: "ok" }],
  generated_at: "2026-05-19T10:00:00.000Z",
};

export function makePraxiaCtx(
  identity: PraxiaIdentity | null = { userId: 42, cabinetId: "cab-1", isAdmin: false },
): PraxiaHandlerContext & {
  cases: { create: ReturnType<typeof vi.fn>; list: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; updateWorkflowStatus: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; audit: ReturnType<typeof vi.fn> };
  clients: {
    create: ReturnType<typeof vi.fn>;
    list: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
    updateEmails: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    listAffaires: ReturnType<typeof vi.fn>;
  };
  agents: { list: ReturnType<typeof vi.fn>; startRun: ReturnType<typeof vi.fn> };
  audit: { log: ReturnType<typeof vi.fn> };
  health: { check: ReturnType<typeof vi.fn> };
  mail: MailStore;
  mailProviderFactory: () => MailProvider;
  llm: { chat: ReturnType<typeof vi.fn> };
  tasks: { list: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; setDone: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  deadlines: { list: ReturnType<typeof vi.fn>; listRange: ReturnType<typeof vi.fn>; listOverdue: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  notifications: NotificationStore;
} {
  const cases = {
    create: vi.fn(() => Promise.resolve(SAMPLE_CASE)),
    list: vi.fn(() => Promise.resolve({ data: [SAMPLE_CASE], next_cursor: null })),
    get: vi.fn((args: { id: string }) =>
      Promise.resolve(args.id === SAMPLE_CASE.id ? SAMPLE_CASE : null),
    ),
    update: vi.fn(() => Promise.resolve(null)),
    updateWorkflowStatus: vi.fn(() => Promise.resolve(SAMPLE_CASE)),
    delete: vi.fn(() => Promise.resolve(false)),
    audit: vi.fn(() => Promise.resolve([{ id: "a-1", action_type: "chat" }])),
  };
  const clients = {
    create: vi.fn((input: { cabinet_id: string; name: string; contact: string | null }) => ({
      id: "00000000-cccc-cccc-cccc-000000000001",
      cabinet_id: input.cabinet_id,
      name: input.name,
      contact: input.contact,
      kind: "person" as const,
      phone: null,
      emails: [] as string[],
      address_line: null,
      postal_code: null,
      city: null,
      siret: null,
      notes: null,
      created_at: "2026-05-19T10:00:00.000Z",
    })),
    list: vi.fn(() => [
      {
        id: "00000000-cccc-cccc-cccc-000000000001",
        cabinet_id: "cab-1",
        name: "Client Test",
        contact: null,
        kind: "person" as const,
        phone: null,
        emails: [] as string[],
        address_line: null,
        postal_code: null,
        city: null,
        siret: null,
        notes: null,
        created_at: "2026-05-19T10:00:00.000Z",
      },
    ]),
    get: vi.fn((args: { id: string; cabinet_id: string }) =>
      args.id === "00000000-cccc-cccc-cccc-000000000001"
        ? {
            id: "00000000-cccc-cccc-cccc-000000000001",
            cabinet_id: args.cabinet_id,
            name: "Client Test",
            contact: null,
            kind: "person" as const,
            phone: null,
            emails: [] as string[],
            address_line: null,
            postal_code: null,
            city: null,
            siret: null,
            notes: null,
            created_at: "2026-05-19T10:00:00.000Z",
          }
        : null,
    ),
    updateEmails: vi.fn(),
    update: vi.fn((args: { id: string; cabinet_id: string; patch: Record<string, unknown> }) => ({
      id: args.id,
      cabinet_id: args.cabinet_id,
      name: (args.patch.name as string | undefined) ?? "Client Test",
      contact: (args.patch.contact as string | null | undefined) ?? null,
      kind: (args.patch.kind as "person" | "company" | undefined) ?? "person",
      phone: (args.patch.phone as string | null | undefined) ?? null,
      emails: (args.patch.emails as string[] | undefined) ?? [],
      address_line: (args.patch.address_line as string | null | undefined) ?? null,
      postal_code: (args.patch.postal_code as string | null | undefined) ?? null,
      city: (args.patch.city as string | null | undefined) ?? null,
      siret: (args.patch.siret as string | null | undefined) ?? null,
      notes: (args.patch.notes as string | null | undefined) ?? null,
      created_at: "2026-05-19T10:00:00.000Z",
    })),
    listAffaires: vi.fn(() => []),
  };
  const agents = {
    list: vi.fn(() => Promise.resolve([SAMPLE_AGENT])),
    startRun: vi.fn(() =>
      Promise.resolve<AgentRunStartedResponse>({
        run_id: "run-1",
        status: "queued",
        started_at: "2026-05-19T10:00:00.000Z",
      }),
    ),
  };
  const tasks = {
    list: vi.fn(() => []),
    create: vi.fn((input: { cabinet_id: string; case_id: string; title: string }) => ({
      id: "00000000-dddd-dddd-dddd-000000000001",
      cabinet_id: input.cabinet_id,
      case_id: input.case_id,
      title: input.title,
      done: false,
      created_at: "2026-05-19T10:00:00.000Z",
    })),
    setDone: vi.fn(() => null),
    delete: vi.fn(() => false),
  };
  const deadlines = {
    list: vi.fn(() => []),
    create: vi.fn((input: { cabinet_id: string; case_id: string; label: string; due_date: string }) => ({
      id: "00000000-eeee-eeee-eeee-000000000001",
      cabinet_id: input.cabinet_id,
      case_id: input.case_id,
      label: input.label,
      due_date: input.due_date,
      created_at: "2026-05-19T10:00:00.000Z",
      kind: "echeance" as const,
      source_document_id: null,
      source_excerpt: null,
      done_at: null,
    })),
    listRange: vi.fn(() => []),
    listOverdue: vi.fn(() => []),
    update: vi.fn(() => null),
    delete: vi.fn(() => false),
  };
  const score = { computeCurrent: vi.fn(() => Promise.resolve(SAMPLE_SCORE)) };
  const health = { check: vi.fn(() => Promise.resolve(HEALTH_OK)) };
  const audit = { log: vi.fn(() => Promise.resolve()) };
  const auth = {
    verifyBearer: vi.fn((token: string | null) =>
      Promise.resolve(token === "valid-token" ? identity : null),
    ),
  };
  const mail = makeMemoryMailStore(identity?.cabinetId ?? "cab-1");
  const notifications = makeMemoryNotificationStore(identity?.cabinetId ?? "cab-1");
  const llm = {
    chat: vi.fn(() => Promise.resolve({
      message: { role: "assistant", content: "Résumé Alia: le client demande des pièces complémentaires." },
      done: true,
    })),
  };
  return {
    auth, audit, cases, clients, agents, score, health, tasks, deadlines, mail, notifications,
    mailProviderFactory: () => fakeMailProvider,
    llm: llm as unknown as PraxiaHandlerContext["llm"] & { chat: ReturnType<typeof vi.fn> },
  };
}

export { SAMPLE_CASE, SAMPLE_AGENT, SAMPLE_SCORE, HEALTH_OK };
