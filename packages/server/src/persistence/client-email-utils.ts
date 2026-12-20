/** Extrait une adresse email d'un champ contact libre. */
export function emailFromContact(contact: string | null | undefined): string | null {
  if (!contact) return null;
  const m = contact.match(/[\w.+-]+@[\w.-]+\.\w{2,}/i);
  const email = m?.[0];
  return email ? email.trim().toLowerCase() : null;
}

export function parseEmailsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is string => typeof x === "string").map((e) => e.trim().toLowerCase());
  } catch {
    return [];
  }
}

export function serializeEmailsJson(emails: readonly string[]): string {
  const uniq = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@")))];
  return JSON.stringify(uniq);
}
