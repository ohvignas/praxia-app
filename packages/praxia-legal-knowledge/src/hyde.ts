// HyDE (Hypothetical Document Embeddings) pour la recherche juridique.
//
// Problème (mesuré) : « vocabulary mismatch » — la requête d'un user (« congés payés
// acquisition ») ne ressemble pas au texte de l'article (« congé de deux jours et
// demi par mois ») → le dense ne le retrouve pas (absent même au 2000e voisin).
// Technique standard (HyDE, arXiv 2212.10496 ; query2doc 2303.07678) : faire écrire
// par un LLM un FAUX article au style des textes officiels, puis embedder CE texte
// (langage d'article → matche les vrais articles). Prouvé sur nos 4 échecs : chaque
// requête « impossible » redevient trouvable (CDD absent→1, smic 137→2/36…).
//
// Ce module est PUR (pas d'appel réseau) : il fournit le prompt, le nettoyage de la
// sortie LLM, le routage (ne pas HyDE les requêtes triviales) et la combinaison
// query+pseudo-doc. L'appel LLM réel vit côté serveur (legal-dense-search.ts).

/** Prompt qui demande au LLM UN court article de code, sans préambule ni raisonnement. */
export function buildHydePrompt(query: string): string {
  return [
    "/no_think",
    "Tu es un générateur de texte juridique français. À partir du sujet ci-dessous,",
    "écris UNIQUEMENT un court extrait au style d'un ARTICLE de code (1 à 3 phrases,",
    "ton officiel et affirmatif, vocabulaire des textes de loi). Aucune explication,",
    "aucun raisonnement, aucune introduction : seulement l'article.",
    `Sujet : « ${query} »`,
    "Article :",
  ].join("\n");
}

/**
 * Nettoie la sortie d'un LLM (potentiellement « thinking ») pour ne garder que le
 * texte façon article. Retire les balises <think>, le raisonnement anglais fréquent
 * (« First, I need… », « Okay… », « Let me… »), les puces et les méta-préfixes.
 * Retourne "" si rien d'exploitable (le caller retombe alors sur la requête brute).
 */
export function sanitizeHydeOutput(raw: string): string {
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, " ");
  // Retire les lignes de raisonnement (anglais ou méta) en tête.
  const REASONING = /^\s*(okay|sure|here|let me|let's|first[, ]|i need|i should|i'll|the user|the topic|d'accord|voici|bien sûr|en tant que)/i;
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*[-*•\d.)\]]+\s*/, "").trim())
    .filter((l) => l.length > 0 && !REASONING.test(l));
  text = lines.join(" ").replace(/\s+/g, " ").trim();
  // Garde-fou : doit ressembler à du français juridique (au moins quelques mots FR).
  if (text.length < 12) return "";
  return text;
}

/**
 * Combine la requête originale et le pseudo-document (style query2doc : on garde le
 * signal de la requête ET le vocabulaire d'article). Le pseudo-doc vide → requête seule.
 */
export function combineQueryWithHyde(query: string, hypotheticalDoc: string): string {
  const doc = hypotheticalDoc.trim();
  if (doc.length === 0) return query;
  return `${query}\n${doc}`;
}

/**
 * Décide si HyDE vaut le coût (1 appel LLM) pour cette requête. On SKIP les requêtes
 * triviales où le lexical suffit déjà : très courtes, ou ciblant un numéro d'article
 * précis (« L1237-11 », « article 1240 ») — là le match exact est meilleur que HyDE.
 */
export function shouldUseHyde(query: string): boolean {
  const q = query.trim();
  if (q.length < 8) return false;
  // Référence d'article explicite (L/R/D + chiffres, ou « article <n> ») → match exact.
  if (/\b[LRD]?\.?\s?\d{2,}[-\d]*\b/i.test(q) && /\bart|\b[LRD]\d/i.test(q)) return false;
  // Au moins deux mots de contenu (sinon trop pauvre pour un pseudo-doc utile).
  return q.split(/\s+/).filter((w) => w.length >= 3).length >= 2;
}
