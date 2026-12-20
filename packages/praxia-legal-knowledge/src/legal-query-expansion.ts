/**
 * Expansion de requête juridique FR par synonymes déterministes.
 *
 * Toutes les clés et valeurs sont NORMALISÉES : minuscules, sans accents, sans
 * tirets — exactement ce que produit `tokenize()` dans legal-search.ts
 * (NFD + strip ̀-ͯ + isTokenChar accepte a-z/0-9 uniquement).
 *
 * NB : les tirets sont séparateurs pour le tokenizer, donc « délai-congé »
 * est tokenisé en ["delai", "conge"] → les clés ici n'utilisent pas de tirets.
 */

/** Groupes de synonymes juridiques FR (termes normalisés : minuscule, sans accents, sans tirets). */
const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  // Fin de contrat / bail
  ["resiliation", "rupture", "conge", "denonciation"],

  // Préavis
  ["preavis", "delai", "conge"],

  // Bail / location
  ["bail", "location", "locataire", "bailleur", "loyer"],

  // Licenciement / fin de travail
  ["licenciement", "rupture", "renvoi", "destitution"],

  // Contrat / convention
  ["contrat", "convention", "engagement", "accord"],

  // Salarié / employé
  ["salarie", "employe", "travailleur", "agent"],

  // Démission
  ["demission", "abandon", "renonciation"],

  // Vice / défaut
  ["vice", "defaut", "malfacon", "non-conformite", "anomalie"],

  // Garantie
  ["garantie", "assurance", "caution", "cautionnement"],

  // Clause contractuelle
  ["clause", "stipulation", "disposition", "article"],

  // Juridiction / tribunal
  ["juridiction", "tribunal", "cour", "juge", "magistrat"],

  // Appel / recours
  ["appel", "pourvoi", "recours", "contestation"],

  // Responsabilité / faute
  ["responsabilite", "faute", "prejudice", "dommage", "tort"],

  // Prescription / délai légal
  ["prescription", "delai", "forclusion", "peremption"],

  // Nullité / annulation
  ["nullite", "annulation", "caducite", "invalidite"],

  // Indemnité / réparation
  ["indemnite", "indemnisation", "reparation", "dedommagement", "compensation"],

  // Propriété / immeuble
  ["propriete", "immeuble", "bien", "foncier", "parcelle"],

  // Succession / héritage
  ["succession", "heritage", "heritier", "legs", "testament"],

  // Divorce / séparation
  ["divorce", "separation", "dissolution", "rupture"],

  // Infraction / délit (pénal). « faute » RETIRÉ de ce groupe : il y polluait
  // les requêtes de droit du travail (« faute grave » → expansé vers crime/délit
  // → renvoyait du Code pénal/décrets au lieu des articles de licenciement).
  // « faute » reste dans le groupe responsabilité civile ci-dessus.
  ["infraction", "delit", "crime", "contravention"],

  // Preuve / pièce
  ["preuve", "evidence", "document", "justificatif", "piece"],
];

/** Index term → ensemble des synonymes du même groupe (terme inclus). */
const INDEX = new Map<string, Set<string>>();
for (const group of SYNONYM_GROUPS) {
  for (const term of group) {
    const existing = INDEX.get(term) ?? new Set<string>();
    for (const synonym of group) existing.add(synonym);
    INDEX.set(term, existing);
  }
}

const MAX_EXPANSION = 24;

/**
 * Élargit une liste de termes normalisés avec leurs synonymes juridiques.
 * La liste retournée est dédoublonnée et bornée à MAX_EXPANSION termes.
 */
export function expandQueryTerms(terms: readonly string[]): string[] {
  const out = new Set<string>(terms);
  for (const term of terms) {
    const synonyms = INDEX.get(term);
    if (!synonyms) continue;
    for (const synonym of synonyms) {
      if (out.size >= MAX_EXPANSION) break;
      out.add(synonym);
    }
  }
  return [...out];
}
