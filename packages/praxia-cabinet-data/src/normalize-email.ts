export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function parseFromAddress(raw: string): { name: string | null; email: string } {
  const s = (raw ?? "").trim();
  const m = s.match(/^(.*?)\s*<([^>]+)>\s*$/);
  if (m) {
    const email = normalizeEmail(m[2] ?? "");
    const name = (m[1] ?? "").trim().replace(/^"|"$/g, "") || null;
    return { name, email: email.includes("@") ? email : "" };
  }
  const email = normalizeEmail(s);
  return { name: null, email: email.includes("@") ? email : "" };
}
