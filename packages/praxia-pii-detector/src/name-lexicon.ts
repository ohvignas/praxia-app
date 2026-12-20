// Lexique des mots capitalisés courants qui ne sont PAS des noms de personne
// (S6b, banc E3). Écrit à la main pour le banc E3 (branche exp/name-detection-e3,
// commit 14a6e6de), par catégories génériques et avant toute mesure : mois,
// jours, fêtes ; institutions et termes juridiques ; civilités ; sigles de
// sociétés ; 30 plus grandes villes de France, régions et pays usuels ;
// mots-outils capitalisables. Aucune source tierce : pas de licence à respecter.
export const LEXICON_WORDS: readonly string[] = [
  // mois, jours, fêtes
  "janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre",
  "novembre", "décembre", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche",
  "noël", "pâques", "pentecôte", "toussaint", "ascension", "assomption",
  // institutions, fonctions, termes juridiques
  "cour", "conseil", "état", "code", "tribunal", "chambre", "section", "article", "loi", "décret",
  "ordonnance", "règlement", "convention", "république", "président", "présidente", "premier",
  "ministre", "ministère", "préfet", "préfecture", "procureur", "bâtonnier", "défenseur",
  "médiateur", "gouvernement", "justice", "sceaux", "garde", "assemblée", "sénat", "union",
  "europe", "européenne", "cassation", "appel", "cass", "ordre", "barreau", "juge", "greffe",
  "maître", "monsieur", "madame", "mademoiselle", "roi",
  // abréviations de civilité, titres
  "m", "mm", "me", "mme", "mmes", "mlle", "reine", "prince", "saint", "sainte",
  "ville", "commune", "département", "région", "nation", "national", "nationale",
  "sarl", "sas", "sa", "sci", "eurl", "snc", "ue",
  // lieux : 30 plus grandes villes + régions/pays usuels
  "france", "paris", "marseille", "lyon", "toulouse", "nice", "nantes", "montpellier",
  "strasbourg", "bordeaux", "lille", "rennes", "toulon", "reims", "saint-étienne", "le havre",
  "villeurbanne", "dijon", "angers", "grenoble", "nîmes", "aix", "brest", "limoges", "tours",
  "amiens", "perpignan", "metz", "besançon", "orléans", "rouen", "bretagne", "normandie",
  "provence", "alsace", "lorraine", "bourgogne", "corse", "allemagne", "belgique", "suisse",
  "espagne", "italie", "québec", "canada",
  // mots-outils fréquents en majuscule
  "le", "la", "les", "un", "une", "des", "du", "de", "et", "ou", "mais", "donc", "or", "ni", "car",
  "par", "pour", "sur", "dans", "selon", "durant", "pendant", "vu", "attendu", "considérant",
];
