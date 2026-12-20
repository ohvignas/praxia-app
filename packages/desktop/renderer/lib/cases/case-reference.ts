export const CASE_REFERENCE_STORAGE_KEY = "praxia.caseReference";

export interface CaseReferenceSettings {
  prefix: string;
  next: number;
  year: number;
}

export const DEFAULT_CASE_REFERENCE_SETTINGS: CaseReferenceSettings = {
  prefix: "AFF",
  next: 1,
  year: new Date().getFullYear(),
};

const REF_PATTERN = /^([A-Za-z0-9]+)-(\d{4})-(\d+)$/;

export function formatCaseReference(prefix: string, year: number, n: number): string {
  return `${prefix}-${year}-${String(n).padStart(4, "0")}`;
}

function settingsForYear(settings: CaseReferenceSettings, year: number): CaseReferenceSettings {
  if (settings.year === year) return settings;
  return { prefix: settings.prefix, next: 1, year };
}

export function peekNextCaseReference(
  settings: CaseReferenceSettings,
  year: number,
  existing: readonly string[],
): string {
  const resolved = settingsForYear(settings, year);
  const taken = new Set(existing);
  let n = resolved.next;
  let ref = formatCaseReference(resolved.prefix, year, n);
  while (taken.has(ref)) {
    n += 1;
    ref = formatCaseReference(resolved.prefix, year, n);
  }
  return ref;
}

export function markCaseReferenceUsed(
  settings: CaseReferenceSettings,
  usedRef: string,
  year: number,
): CaseReferenceSettings {
  const resolved = settingsForYear(settings, year);
  const match = REF_PATTERN.exec(usedRef.trim());
  if (match && match[1] === resolved.prefix && Number(match[2]) === year) {
    const used = Number(match[3]);
    return { prefix: resolved.prefix, next: Math.max(resolved.next, used + 1), year };
  }
  return { prefix: resolved.prefix, next: resolved.next + 1, year };
}

function isSettings(value: unknown): value is CaseReferenceSettings {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.prefix === "string" &&
    v.prefix.trim().length > 0 &&
    Number.isInteger(v.next) &&
    (v.next as number) >= 1 &&
    Number.isInteger(v.year) &&
    (v.year as number) >= 2000
  );
}

export function loadCaseReferenceSettings(): CaseReferenceSettings {
  try {
    const raw = localStorage.getItem(CASE_REFERENCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CASE_REFERENCE_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    if (!isSettings(parsed)) return { ...DEFAULT_CASE_REFERENCE_SETTINGS };
    return { prefix: parsed.prefix.trim(), next: parsed.next, year: parsed.year };
  } catch {
    return { ...DEFAULT_CASE_REFERENCE_SETTINGS };
  }
}

export function saveCaseReferenceSettings(settings: CaseReferenceSettings): void {
  const prefix = settings.prefix.trim() || DEFAULT_CASE_REFERENCE_SETTINGS.prefix;
  const next = settings.next >= 1 ? settings.next : 1;
  try {
    localStorage.setItem(
      CASE_REFERENCE_STORAGE_KEY,
      JSON.stringify({ prefix, next, year: settings.year }),
    );
  } catch {
    /* quota / private mode — the next dialog open will fall back to defaults */
  }
}

export function consumeCaseReference(usedRef: string, year = new Date().getFullYear()): void {
  saveCaseReferenceSettings(markCaseReferenceUsed(loadCaseReferenceSettings(), usedRef, year));
}

export function suggestCaseReference(
  existing: readonly string[] = [],
  year = new Date().getFullYear(),
): string {
  return peekNextCaseReference(loadCaseReferenceSettings(), year, existing);
}
