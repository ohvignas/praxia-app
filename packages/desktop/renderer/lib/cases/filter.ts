import type { CaseFixture } from "@/lib/fixtures/cases";

/** Case-insensitive substring match over the searchable text fields. */
export function matchesSearch(c: CaseFixture, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === "") return true;
  return [c.ref, c.client, c.title ?? "", c.matter].some((field) =>
    field.toLowerCase().includes(q),
  );
}

/** Apply the search query to the loaded cases (no status buckets — no real status model yet). */
export function applyFilters(
  cases: readonly CaseFixture[],
  query: string,
): readonly CaseFixture[] {
  return cases.filter((c) => matchesSearch(c, query));
}

/** Sum of real per-case piece counts. */
export function totalPieces(cases: readonly CaseFixture[]): number {
  return cases.reduce((sum, c) => sum + c.pieces, 0);
}
