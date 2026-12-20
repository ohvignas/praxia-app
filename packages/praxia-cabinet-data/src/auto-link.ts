import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { findClientsByEmail } from "./clients.js";
import { parseFromAddress } from "./normalize-email.js";

export function resolveAutoLinkClientId(
  db: DatabaseType,
  input: { cabinetId: string; fromAddr: string },
): string | null {
  const { email } = parseFromAddress(input.fromAddr);
  if (!email) return null;
  const clients = findClientsByEmail(db, { cabinetId: input.cabinetId, email });
  return clients.length === 1 ? clients[0]!.id : null;
}
