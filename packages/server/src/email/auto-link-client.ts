import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { parseEmailsJson } from "../persistence/client-email-utils.js";
import { parseEmailAddress } from "../persistence/mail-store.js";

/** Résout un client unique à partir de l'expéditeur, ou null si ambigu / inconnu. */
export function resolveAutoLinkClientId(
  db: DatabaseType,
  input: { cabinet_id: string; from_addr: string },
): string | null {
  const { email } = parseEmailAddress(input.from_addr);
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  const rows = db
    .prepare("SELECT id, emails FROM client WHERE cabinet_id = ?")
    .all(input.cabinet_id) as Array<{ id: string; emails: string }>;
  const matches = rows.filter((r) => parseEmailsJson(r.emails).includes(normalized));
  return matches.length === 1 ? matches[0]!.id : null;
}
