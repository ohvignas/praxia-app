export const AGENT_COMMAND_DOCS: Record<string, string> = {
  chercher_dossier: "Trouve une affaire du cabinet (réf, client, intitulé) ; pas le dossier déjà ouvert.",
  consulter_affaire: "Fiche de l'affaire ouverte (client, étape, noms des pièces, tâches, échéances, mails). Sans affaire : le dit.",
  chercher_dans_ce_dossier: "Cherche dans les pièces de l'affaire ouverte (RAG). Sans affaire : le dit.",
  creer_dossier: "Crée une affaire (demande confirmation).",
  creer_document: "Rédige une pièce dans l'affaire (demande confirmation).",
  chercher_bibliotheque_juridique: "Cherche dans le pack juridique local et cite l'article / l'arrêt.",
  lire_article: "Lit l'article entier de la bibliothèque juridique en ligne (id d'un résultat) avant d'en citer un chiffre.",
  resoudre_reference: "Retrouve dans la bibliothèque en ligne la référence exacte citée (article, loi, arrêt), sans recherche plein texte.",
  chercher_lot_juridique: "Lance jusqu'à 5 recherches juridiques courtes en une fois (termes abstraits, jamais un fait du dossier).",
  lire_documents: "Lit plusieurs textes de la bibliothèque en ligne par identifiant officiel (LEGIARTI, JORFTEXT, ECLI…).",
  citations_article: "Liste les décisions qui citent un article (ou ce qu'un document cite), à partir de son id.",
  chercher_emails: "Cherche dans les mails du cabinet.",
  lire_fil_email: "Lit un fil mail (threadId).",
  envoyer_email: "Prépare un envoi mail (demande confirmation).",
  ouvrir_dossier: "Ouvre une affaire dans l'app (id ou réf exacte).",
  ouvrir_pieces: "Ouvre l'onglet Pièces d'une affaire.",
  rechercher_web: "Recherche web (si le toggle est ON).",
  recherche_approfondie: "Recherche locale multi-étapes (si le toggle est ON).",
};

/** Un nom d'outil (MCP inclus) est injecté dans le prompt : on exclut tout ce qui n'est pas un identifiant simple. */
const TOOL_NAME_RE = /^[a-z0-9_]{1,64}$/i;

export function formatCommandCatalog(names: string[]): string {
  const lines = names.filter((name) => TOOL_NAME_RE.test(name)).map((name) => {
    const doc = AGENT_COMMAND_DOCS[name] ?? "Outil additionnel (connecteur).";
    return `- \`${name}\` : ${doc}`;
  });
  return `Commandes disponibles (uniquement celles-ci) :\n${lines.join("\n")}`;
}

export function systemWithCommands(system: string, toolNames: string[]): string {
  return `${system}\n\n${formatCommandCatalog(toolNames)}`;
}
