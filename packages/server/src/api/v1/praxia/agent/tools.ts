import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { noOpenCaseBrief } from "./case-brief";
import type { AgentToolDeps, LegalNavigationDeps } from "./tool-deps";
import { NAVIGATION_ID_SCHEMES } from "../../../../legal-remote/navigation";
import { LegalLibraryUnavailableError } from "../../../../legal-remote/remote-search";
import { LEGAL_QUERY_EMPTY, LEGAL_QUERY_MAX_CHARS, LEGAL_QUERY_TOO_LONG, legalQueryProblem } from "./legal-query";

export { LEGAL_QUERY_MAX_CHARS, LEGAL_QUERY_TOO_LONG, LEGAL_QUERY_EMPTY } from "./legal-query";

export interface AgentScope {
  caseId?: string;
}

export function buildAgentTools(deps: AgentToolDeps, scope: AgentScope = {}) {
  const searchLegal = deps.searchLegalLibrary;
  return {
    ...(searchLegal
      ? {
          chercher_bibliotheque_juridique: tool({
            description:
              "Cherche dans la bibliothèque juridique Praxia (codes, lois, règlements, conventions " +
              "collectives, jurisprudence). Utilise-la pour fonder une réponse de droit " +
              "et CITE toujours la référence officielle (article, arrêt) renvoyée. " +
              "Formule la requête en termes juridiques abstraits, sans nom ni fait du dossier.",
            inputSchema: z.object({
              query: z
                .string()
                .describe(`Termes juridiques (notion, article, arrêt), ${LEGAL_QUERY_MAX_CHARS} caractères au plus`),
              limit: z.number().int().min(1).max(10).optional(),
            }),
            execute: async ({ query, limit }) => {
              // Garde « termes de recherche » : requête vide ou trop longue, rien n'est envoyé ; l'assistant reformule.
              const problem = legalQueryProblem(query);
              if (problem === LEGAL_QUERY_EMPTY) {
                return { error: LEGAL_QUERY_EMPTY, message: "Donne quelques termes juridiques à chercher (notion, article, arrêt)." };
              }
              if (problem === LEGAL_QUERY_TOO_LONG) {
                return {
                  error: LEGAL_QUERY_TOO_LONG,
                  message: `Reformule en quelques termes juridiques (notion, article, arrêt), ${LEGAL_QUERY_MAX_CHARS} caractères au plus, sans fait du dossier.`,
                };
              }
              let results: Awaited<ReturnType<typeof searchLegal>>;
              try {
                results = await searchLegal({ query, limit: limit ?? 5 });
              } catch (err) {
                // Jamais de crash du tour : message clair à l'agent (aucun détail technique).
                return {
                  count: 0,
                  results: [],
                  error:
                    err instanceof LegalLibraryUnavailableError
                      ? err.message
                      : "La bibliothèque juridique est indisponible pour le moment. Réponds sans source vérifiée et signale-le à l'avocat.",
                };
              }
              // La requête envoyée n'est pas celle posée (nom retiré avant l'envoi) : le modèle doit le savoir, dans
              // tous les cas de retour.
              const notice = (results as { notice?: unknown }).notice;
              const removed = typeof notice === "string" ? { avertissement: notice } : {};
              if (deps.legalCaseLawPending) {
                return {
                  count: results.length,
                  results,
                  ...removed,
                  coverageNotice:
                    "⚠️ La jurisprudence (décisions de justice) est encore en cours de téléchargement " +
                    "et n'est PAS incluse dans ces résultats. Si la question porte sur de la jurisprudence, " +
                    "indique-le à l'utilisateur et propose de réessayer une fois l'installation terminée.",
                };
              }
              return { count: results.length, results, ...removed };
            },
          }),
        }
      : {}),

    ...(deps.readLegalArticle
      ? {
          lire_article: tool({
            description:
              "Lit le texte COMPLET d'un document de la bibliothèque juridique en ligne (article de code ou de convention, " +
              "décision, doctrine fiscale BOFiP, délibération CNIL, question écrite, dossier législatif), à partir de l'`id` " +
              "renvoyé par chercher_bibliotheque_juridique. À utiliser avant de citer un chiffre, un délai ou " +
              "un montant : l'extrait de recherche est tronqué à 300 caractères.",
            inputSchema: z.object({
              id: z.string().min(1).max(160).describe("Identifiant `id` d'un résultat de chercher_bibliotheque_juridique"),
            }),
            execute: async ({ id }) => {
              try {
                const read = await deps.readLegalArticle!({ id });
                if (!read.found || !read.truncated) return read;
                return {
                  ...read,
                  notice:
                    `${read.notice ? `${read.notice} ` : ""}Article trop long : seul son début est disponible. ` +
                    "Ne conclus rien sur la partie manquante.",
                };
              } catch {
                return {
                  found: false,
                  message:
                    "La bibliothèque juridique est indisponible pour le moment. Réponds sans source vérifiée et signale-le à l'avocat.",
                };
              }
            },
          }),
        }
      : {}),

    ...(deps.legalNavigation ? navigationTools(deps.legalNavigation) : {}),

    consulter_affaire: tool({
      description:
        "Fiche de l'affaire ouverte (client, étape, noms des pièces, tâches, échéances, mails). Sans affaire ouverte, le dit clairement.",
      inputSchema: z.object({}),
      execute: async () => {
        const caseId = scope.caseId;
        if (!caseId) return noOpenCaseBrief();
        return deps.getCaseBrief({ caseId });
      },
    }),

    chercher_dans_ce_dossier: tool({
      description:
        "Cherche dans les pièces de l'affaire ouverte (RAG local). Sans affaire ouverte, le dit. Ne cherche pas dans les autres affaires.",
      inputSchema: z.object({
        query: z.string().describe("Question ou termes présents dans les pièces"),
        limit: z.number().int().min(1).max(10).optional(),
      }),
      execute: async ({ query, limit }) => {
        const caseId = scope.caseId;
        if (!caseId) return noOpenCaseBrief();
        return deps.searchCurrentCasePieces({ caseId, query, limit: limit ?? 5 });
      },
    }),

    lire_piece: tool({
      description:
        "Lit le texte d'une pièce de l'affaire ouverte, par parties. À utiliser quand l'extrait de " +
        "chercher_dans_ce_dossier ne suffit pas (liste complète des faits, montants, dates).",
      inputSchema: z.object({
        piece: z.string().min(1).describe("Nom de la pièce (ex. lettre-licenciement.txt) ou son identifiant"),
        partie: z.number().int().min(1).optional().describe("Numéro de la partie à lire (1 par défaut) ; voir partCount"),
      }),
      execute: async ({ piece, partie }) => {
        const caseId = scope.caseId;
        if (!caseId) return noOpenCaseBrief();
        const read = await deps.readCasePiece({
          caseId,
          piece,
          ...(partie !== undefined ? { part: partie } : {}),
        });
        if (!read.found) return read;
        const notices: string[] = [];
        if (read.text.trim() === "") {
          notices.push("Le texte de cette pièce n'a pas pu être lu (document scanné ?).");
        }
        if (read.part < read.partCount) {
          notices.push(`Pièce lue en ${read.partCount} parties : demandez partie ${read.part + 1} pour la suite.`);
        }
        if (read.truncated) {
          notices.push(
            "Cette pièce est trop longue : seul son début est disponible, la fin n'a pas pu être lue. " +
              "Ne conclus rien sur la partie manquante.",
          );
        }
        return notices.length > 0 ? { ...read, notice: notices.join(" ") } : read;
      },
    }),

    chercher_dossier: tool({
      description:
        "Cherche dans les dossiers du cabinet (lecture seule). Mots-clés du client, de l'affaire ou des pièces.",
      inputSchema: z.object({
        query: z.string().describe("Termes de recherche (client, affaire, pièce)"),
        limit: z.number().int().min(1).max(20).optional(),
      }),
      execute: async ({ query, limit }) => {
        const results = await deps.searchDossiers({ query, limit: limit ?? 5 });
        return { count: results.length, results };
      },
    }),

    creer_dossier: tool({
      description: "Crée un nouveau dossier. Action d'écriture : exige la validation de l'avocat.",
      inputSchema: z.object({
        title: z.string().min(1).describe("Intitulé du dossier (ex: Dupont c/ Martin)"),
        clientName: z.string().optional(),
      }),
      needsApproval: true,
      execute: async ({ title, clientName }) => {
        const created = await deps.createDossier(
          clientName === undefined ? { title } : { title, clientName },
        );
        return { dossierId: created.id, title: created.title };
      },
    }),

    creer_document: tool({
      description:
        "Crée un document (acte, courrier, note) dans un dossier. Action d'écriture : exige la validation. " +
        "Si dossierId est omis, le dossier courant est utilisé.",
      inputSchema: z.object({
        dossierId: z.string().optional().describe("Dossier cible ; par défaut le dossier courant"),
        title: z.string().min(1),
        body: z.string().describe("Contenu rédigé du document"),
      }),
      needsApproval: true,
      execute: async ({ dossierId, title, body }) => {
        const target = dossierId ?? scope.caseId;
        if (!target) {
          throw new Error("Aucun dossier cible : précisez dossierId.");
        }
        const doc = await deps.createDocument({ dossierId: target, title, body });
        return { documentId: doc.id, title: doc.title, preview: doc.preview };
      },
    }),

    ...(deps.searchEmails
      ? {
          chercher_emails: tool({
            description:
              "Cherche dans les emails du cabinet (sujet, expéditeur, contenu). Lecture seule, données locales. " +
              "Utilise lire_fil_email avec le threadId pour lire un fil complet.",
            inputSchema: z.object({
              query: z.string().describe("Termes : expéditeur, sujet, contenu"),
              limit: z.number().int().min(1).max(20).optional(),
            }),
            execute: async ({ query, limit }) => {
              const results = await deps.searchEmails!({
                query,
                ...(limit !== undefined ? { limit } : {}),
              });
              return { count: results.length, results };
            },
          }),
        }
      : {}),

    ...(deps.readEmailThread
      ? {
          lire_fil_email: tool({
            description:
              "Lit un fil email complet (tous les messages, texte brut) à partir de son threadId.",
            inputSchema: z.object({ threadId: z.string().min(1) }),
            execute: async ({ threadId }) => {
              const detail = await deps.readEmailThread!({ threadId });
              if (!detail) return { error: "Fil introuvable." };
              return detail;
            },
          }),
        }
      : {}),

    ...(deps.sendEmail
      ? {
          envoyer_email: tool({
            description:
              "Envoie un email depuis un compte connecté du cabinet. Action d'écriture : exige la validation de l'avocat. " +
              "Rédige toujours le texte complet avant d'appeler ce tool.",
            inputSchema: z.object({
              to: z.array(z.string().email()).min(1),
              subject: z.string().min(1).max(998),
              text: z.string().min(1),
              accountId: z.string().optional().describe("Compte expéditeur ; par défaut le premier connecté"),
            }),
            needsApproval: true,
            execute: async ({ to, subject, text, accountId }) => {
              await deps.sendEmail!({
                to,
                subject,
                text,
                ...(accountId !== undefined ? { accountId } : {}),
              });
              return { sent: true, to, subject };
            },
          }),
        }
      : {}),
  };
}

export type AgentTools = ReturnType<typeof buildAgentTools>;

/**
 * Dossier ouvert : l'assistant n'a pas à naviguer (il lit via `lire_piece`).
 * Retire les outils d'ouverture d'écran du client pour qu'il ne s'y rabatte pas.
 */
export function omitNavigationTools(tools: ToolSet, scope: AgentScope): ToolSet {
  if (scope.caseId === undefined) return tools;
  const rest = { ...tools };
  delete rest.ouvrir_dossier;
  delete rest.ouvrir_pieces;
  return rest;
}

const NAVIGATION_UNAVAILABLE =
  "La bibliothèque juridique est indisponible pour le moment. Réponds sans source vérifiée et signale-le à l'avocat.";

/** Refus d'une requête vide ou trop longue (règle « termes de recherche » de `legal-query.ts`), ou null. */
function queryRefusal(query: string): { error: string; message: string } | null {
  const problem = legalQueryProblem(query);
  if (problem === LEGAL_QUERY_EMPTY) return { error: LEGAL_QUERY_EMPTY, message: "Donne quelques termes juridiques à chercher (notion, article, arrêt)." };
  if (problem === LEGAL_QUERY_TOO_LONG) {
    return {
      error: LEGAL_QUERY_TOO_LONG,
      message: `Reformule en quelques termes juridiques (notion, article, arrêt), ${LEGAL_QUERY_MAX_CHARS} caractères au plus, sans fait du dossier.`,
    };
  }
  return null;
}

/** Une exception inattendue de la dépendance devient un message clair (jamais de détail technique). */
async function guarded<T>(f: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await f();
  } catch {
    return { error: NAVIGATION_UNAVAILABLE };
  }
}

/**
 * Navigation dans la bibliothèque juridique en ligne (plan 02 t2, PR 5). Seuls des termes de recherche courts
 * (≤ `LEGAL_QUERY_MAX_CHARS`) ou des identifiants publics partent ; la préparation (noms et données personnelles)
 * et la validation des identifiants ont lieu dans `legal-remote/navigation-agent.ts`, avant tout envoi.
 */
function navigationTools(nav: LegalNavigationDeps) {
  return {
    resoudre_reference: tool({
      description:
        "Retrouve dans la bibliothèque juridique en ligne la référence EXACTE citée (« article L1234-5 du code du travail », " +
        "« loi n° 2008-596 », « Cass. soc. 5 mai 2020 »), sans recherche plein texte. Rend l'`id` à lire avec lire_article. " +
        "Donne la référence seule, jamais la phrase de l'avocat ni un fait du dossier.",
      inputSchema: z.object({
        reference: z.string().describe(`Référence seule, ${LEGAL_QUERY_MAX_CHARS} caractères au plus`),
      }),
      execute: async ({ reference }) => {
        const refused = queryRefusal(reference);
        if (refused) return refused;
        return guarded(() => nav.resolveReference({ reference: reference.trim() }));
      },
    }),

    chercher_lot_juridique: tool({
      description:
        "Lance jusqu'à 5 recherches dans la bibliothèque juridique en ligne en une fois (une par notion à vérifier). " +
        "Chaque requête : quelques termes juridiques abstraits, sans nom ni fait du dossier. Cite la référence renvoyée.",
      inputSchema: z.object({
        requetes: z
          .array(z.string().describe(`Termes juridiques, ${LEGAL_QUERY_MAX_CHARS} caractères au plus`))
          .min(1)
          .max(5),
        limit: z.number().int().min(1).max(10).optional(),
      }),
      execute: async ({ requetes, limit }) => {
        for (const q of requetes) {
          const refused = queryRefusal(q);
          if (refused) return refused;
        }
        return guarded(() => nav.searchBatch({ queries: requetes.map((q) => q.trim()), ...(limit !== undefined ? { limit } : {}) }));
      },
    }),

    lire_documents: tool({
      description:
        "Lit le texte de plusieurs documents de la bibliothèque juridique en ligne par identifiant officiel " +
        "(LEGIARTI, LEGITEXT, JORFTEXT, NOR, ECLI, CELEX, IDCC…), 10 au plus : reprends tels quels les `officialIds` " +
        "d'un résultat de chercher_lot_juridique, sans les écrire de mémoire. Un résultat sans `officialIds` (décision de " +
        "tribunal administratif ou de cour administrative d'appel), ou dont l'identifiant est introuvable, se lit par son " +
        "`id` : `{ id }`, tel que rendu par chercher_lot_juridique, resoudre_reference ou citations_article. Jamais un numéro de pourvoi ou de requête. Sans `full`, " +
        "chaque texte est un extrait de 2 000 caractères (`truncated`) ; `full: true` rend le texte complet (20 000 " +
        "caractères au plus par document), pour 3 identifiants au plus.",
      inputSchema: z.object({
        ids: z
          .array(
            z.union([
              z
                .object({
                  scheme: z.enum(NAVIGATION_ID_SCHEMES),
                  value: z.string().min(1).max(200),
                })
                .strict(),
              z.object({ id: z.string().min(1).max(200).describe("`id` d'un résultat") }).strict(),
            ]),
          )
          .min(1)
          .max(10),
        full: z.boolean().optional().describe("Texte complet : 3 identifiants au plus"),
      }),
      execute: async ({ ids, full }) => guarded(() => nav.readDocuments({ ids, ...(full === true ? { full: true } : {}) })),
    }),

    citations_article: tool({
      description:
        "Liste les décisions qui citent un article (direction « in », par défaut) ou ce que cite un document (« out »), " +
        "à partir de l'`id` d'un résultat de la bibliothèque en ligne. Seuls les articles de codes et de conventions " +
        "(LEGI, KALI) et les décisions publiées se parcourent ainsi.",
      inputSchema: z.object({
        id: z.string().min(1).max(160).describe("Identifiant `id` renvoyé par la recherche ou par resoudre_reference"),
        direction: z.enum(["in", "out"]).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ id, direction, limit }) =>
        guarded(() => nav.citations({ id, direction: direction ?? "in", ...(limit !== undefined ? { limit } : {}) })),
    }),
  };
}
