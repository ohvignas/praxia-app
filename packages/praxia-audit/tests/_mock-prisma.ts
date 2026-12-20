// Helper de test — construit un PrismaClientLike en mémoire (table audit_log).
import type { PrismaClientLike } from "../src/audit-logger.js";
import type { AuditLogRow } from "../src/types.js";

type Row = AuditLogRow & { synced_to_cloud: boolean };

type FindFirstArgs = Parameters<PrismaClientLike["audit_log"]["findFirst"]>[0];
type CreateArgs = Parameters<PrismaClientLike["audit_log"]["create"]>[0];
type FindManyArgs = Parameters<PrismaClientLike["audit_log"]["findMany"]>[0];

export interface MockPrismaHandle {
  prisma: PrismaClientLike;
  rows: Row[];
}

export function makeMockPrisma(): MockPrismaHandle {
  const rows: Row[] = [];

  const txClient: PrismaClientLike = {
    audit_log: {
      findFirst: (_args: FindFirstArgs): Promise<{ entry_hash: string } | null> => {
        const sorted = [...rows].sort(
          (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        );
        const first = sorted[0];
        return Promise.resolve(first ? { entry_hash: first.entry_hash } : null);
      },
      create: (args: CreateArgs): Promise<unknown> => {
        rows.push(args.data);
        return Promise.resolve(args.data);
      },
      findMany: (_args: FindManyArgs): Promise<AuditLogRow[]> =>
        Promise.resolve(
          [...rows].sort(
            (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
          ),
        ),
    },
    $transaction: <T>(fn: (tx: PrismaClientLike) => Promise<T>): Promise<T> => fn(txClient),
  };

  return { prisma: txClient, rows };
}
