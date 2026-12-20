// Rapprochement de noms (personnes et sociétés) tolérant aux graphies :
// accents, casse, ordre des mots, tirets, formes juridiques, une faute de frappe.

const GENERIC_WORDS = new Set(["societe", "cabinet", "maitre"]);
const MIN_TOKEN = 4;
const FUZZY_MIN_LENGTH = 6;
// Titre d'avocat placé devant le nom (« Me », « Maître », « Mᵉ », « Mtre ») : ne fait pas partie du nom.
const TITLES = new Set(["me", "maitre", "mtre"]);
const LEGAL_FORMS = new Set(["sas", "sasu", "sarl", "eurl", "sa", "snc", "scp", "scm", "sci", "selarl"]);

function words(s: string): string[] {
  const all = s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 0);
  let start = 0;
  while (start < all.length - 1 && TITLES.has(all[start] ?? "")) start++;
  return all.slice(start);
}

export function normalizeName(s: string): string[] {
  return words(s).filter((w) => w.length >= MIN_TOKEN && !GENERIC_WORDS.has(w));
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length] ?? 0;
}

function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  return Math.min(a.length, b.length) >= FUZZY_MIN_LENGTH && levenshtein(a, b) <= 1;
}

// Nom sans aucun mot de 4 lettres (« SAS Le Lys ») : on ne compare que s'il reste
// au moins deux mots hors forme juridique, présents dans le même ordre chez l'autre.
function shortNamesMatch(a: string, b: string): boolean {
  const wa = words(a).filter((w) => !LEGAL_FORMS.has(w));
  const wb = words(b).filter((w) => !LEGAL_FORMS.has(w));
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (short.length < 2) return false;
  const haystack = ` ${long.join(" ")} `;
  return haystack.includes(` ${short.join(" ")} `);
}

export function namesMatch(a: string, b: string): boolean {
  const ta = normalizeName(a);
  const tb = normalizeName(b);
  if (ta.length === 0 || tb.length === 0) return shortNamesMatch(a, b);
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const covered = short.filter((t) => long.some((u) => tokensMatch(t, u))).length;
  // Un prénom ou un mot partagé ne suffit pas : 2 mots communs dès que les deux noms en ont 2 ou plus.
  return covered >= Math.min(2, short.length);
}
