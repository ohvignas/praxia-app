import { DuckDuckGoSearch, PerplexitySearch, sanitizePrompt } from "@praxia/web-search";
import { webToolsDisabled } from "./web-tools-policy";
import type { JurisdictionId, LegalSearchHit } from "@praxia/legal-knowledge";
import type { PraxiaHandlerContext, PraxiaIdentity } from "../context";
import { handleUploadCaseDocument } from "../cases/handlers";
import { handleSendMail } from "../mail/handlers";
import { createCaseDocumentEvidence } from "../cases/document-evidence";
import { runDeepResearch } from "../research/research-orchestrator";
import type { PraxiaSource } from "../../openai/system-persona";
import { loadCaseBrief } from "./case-brief-live";
import { getCaseDocumentContent, listCaseDocuments } from "../cases/documents";
import { PIECE_READ_CHARS, type AgentToolDeps, type CasePieceRead, type DossierHit, type DossierPieceHit, type LegalArticleRead, type LegalNavigationDeps } from "./tool-deps";
import type { WebSearchToolDeps } from "./web-search-tool";
import type { DeepResearchToolDeps } from "./deep-research-tool";
import type { AgentScope } from "./tools";
import { localPackAllowed } from "./legal-search-mode";
import { abortable, throwIfStopped } from "./tool-abort";

/** Type des options d'upload (interface non exportée) sans la nommer. */
export type DocumentOptions = Parameters<typeof handleUploadCaseDocument>[5];

export interface LiveAgentDepsConfig {
  ctx: PraxiaHandlerContext;
  identity: PraxiaIdentity;
  bearer: string | null;
  documentOptions: DocumentOptions;
  /**
   * Juridiction en portée pour le RAG juridique (chat « bibliothèque » sans dossier).
   * Quand fournie + pack branché, l'outil `chercher_bibliotheque_juridique` est exposé.
   */
  jurisdictionId?: JurisdictionId;
  /**
   * Vrai quand le palier jurisprudence est encore en cours de téléchargement.
   * Propagé aux deps → l'outil `chercher_bibliotheque_juridique` inclut un
   * `coverageNotice` dans son résultat.
   */
  legalCaseLawPending?: boolean;
  /**
   * Repli « pack local absent » : recherche sur le serveur juridique (question
   * pseudonymisée avant envoi). Utilisée seulement si `jurisdictionId` (pack local) est absent.
   */
  remoteLegalSearch?: (input: { query: string; limit?: number }) => Promise<
    { id?: string; citation: string; title: string; snippet: string; url?: string }[]
  >;
  /** Lecture d'un article entier sur le serveur juridique (avec `remoteLegalSearch` seulement). */
  remoteReadArticle?: (input: { id: string }) => Promise<LegalArticleRead>;
  /** Navigation dans la bibliothèque en ligne (avec `remoteLegalSearch` seulement). */
  remoteNavigation?: LegalNavigationDeps;
}

/**
 * Citation imposée au modèle pour toute pièce : `[Pièce: <sourceLabel> — p. <pageRange>]`.
 * Sans page connue (pageRange null), la partie « — p. X » est omise.
 */
export function formatPieceCitation(sourceLabel: string, pageRange: string | null): string {
  return pageRange ? `[Pièce: ${sourceLabel} — p. ${pageRange}]` : `[Pièce: ${sourceLabel}]`;
}

/**
 * Évidence documentaire des outils agent : celle du contexte si branchée (prod :
 * hybride FTS5+vecteurs+reranker via buildCaseRetrievalDeps), sinon repli sur la
 * fabrique FTS5 locale (tests / contexte minimal).
 */
function resolveEvidence(ctx: PraxiaHandlerContext, dataDir: string) {
  return ctx.caseDocumentEvidence ?? createCaseDocumentEvidence({ dataDir });
}

/**
 * Lie le contrat AgentToolDeps aux services métier réels (case store + ingestion).
 * - searchDossiers : ctx.cases.list (pas de search texte) + filtre serveur, puis
 *   pièces matchantes par dossier (évidence RAG) avec citation imposée.
 * - createDossier  : ctx.cases.create (cabinet_id/created_by_id depuis l'identité).
 * - createDocument : handleUploadCaseDocument (le markdown rédigé est ingéré comme une pièce).
 */
export function liveAgentToolDeps(cfg: LiveAgentDepsConfig): AgentToolDeps {
  const { ctx, identity, bearer, documentOptions, jurisdictionId, legalCaseLawPending, remoteLegalSearch, remoteReadArticle, remoteNavigation } = cfg;
  const legalKnowledge = ctx.legalKnowledge;
  const mail = ctx.mail;
  const evidence = resolveEvidence(ctx, documentOptions.dataDir);
  return {
    // Accès emails (recherche / lecture de fil / envoi). Exposé seulement si le store
    // mail est monté (base chiffrée) ; sinon les outils restent absents — même pattern
    // que searchLegalLibrary (l'agent ne propose pas une capacité non câblée).
    // Isolation cabinet : searchThreads et getThread filtrent par cabinet_id en SQL.
    ...(mail
      ? {
          searchEmails: ({ query, limit }: { query: string; limit?: number }) => {
            // Limite cappée à 20 : l'enrichissement from fait 1 requête listMessages
            // par fil, donc un appel non borné pourrait saturer la boucle sync.
            const threads = mail.searchThreads({
              cabinet_id: identity.cabinetId,
              query,
              limit: Math.min(limit ?? 5, 20),
            });
            // Enrichissement `from` depuis le 1er message du fil (même approche que
            // threadToDto côté handlers mail ; peu coûteux sur ≤ 20 fils).
            return Promise.resolve(
              threads.map((t) => {
                const first = mail.listMessages({ thread_id: t.id, account_id: t.account_id })[0];
                const from = first
                  ? first.from_name
                    ? `${first.from_name} <${first.from_addr}>`
                    : first.from_addr
                  : null;
                return {
                  threadId: t.id,
                  subject: t.subject,
                  snippet: t.snippet,
                  from,
                  date: t.last_message_at,
                  unread: t.unread,
                };
              }),
            );
          },

          readEmailThread: ({ threadId }: { threadId: string }) => {
            const thread = mail.getThread({ id: threadId, cabinet_id: identity.cabinetId });
            if (!thread) return Promise.resolve(null);
            const messages = mail.listMessages({
              thread_id: thread.id,
              account_id: thread.account_id,
            });
            return Promise.resolve({
              subject: thread.subject,
              messages: messages.map((m) => ({
                from: m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr,
                date: m.date,
                // Tronqué pour ne pas saturer le contexte du LLM local.
                text: (m.body_text ?? "").slice(0, 4000),
              })),
            });
          },

          sendEmail: async ({
            to,
            subject,
            text,
            accountId,
          }: {
            to: string[];
            subject: string;
            text: string;
            accountId?: string;
          }) => {
            // Choix du compte : celui demandé, sinon le premier compte connecté.
            const accounts = mail.listAccounts({ cabinet_id: identity.cabinetId });
            const account = accountId
              ? accounts.find((a) => a.id === accountId)
              : accounts.find((a) => a.status === "connected");
            if (!account) {
              throw new Error("Aucun compte email connecté pour ce cabinet.");
            }
            // Même voie que l'écran Messages : handleSendMail (auth + validation zod
            // + scoping cabinet + provider.send) — pas de réplication de sa mécanique.
            const outcome = await handleSendMail(
              { account_id: account.id, to, subject, text },
              bearer,
              ctx,
            );
            if (!outcome.ok) {
              throw new Error(outcome.body.error.message);
            }
            return { ok: true as const };
          },
        }
      : {}),

    // RAG juridique scopé à une juridiction explicite (chat « bibliothèque »). Exposé
    // seulement si une juridiction est en portée ET un pack est branché ; sinon
    // l'outil reste absent (l'agent ne propose pas une capacité non câblée).
    ...(jurisdictionId && legalKnowledge?.search
      ? {
          searchLegalLibrary: async ({ query, limit }) => {
            const hits = (await legalKnowledge.search({
              jurisdictionId,
              query,
              limit: limit ?? 5,
            })) as LegalSearchHit[];
            return hits.map((h) => ({
              citation: h.citation,
              title: h.title,
              snippet: h.text,
              ...(h.url ? { url: h.url } : {}),
            }));
          },
        }
      : remoteLegalSearch
        ? {
            searchLegalLibrary: remoteLegalSearch,
            ...(remoteReadArticle ? { readLegalArticle: remoteReadArticle } : {}),
            ...(remoteNavigation ? { legalNavigation: remoteNavigation } : {}),
          }
        : {}),

    // Propagé depuis route.ts (résolution asynchrone de getLegalLibraryCoverage).
    ...(legalCaseLawPending ? { legalCaseLawPending: true as const } : {}),

    async searchDossiers({ query, limit }) {
      const res = await ctx.cases.list({
        limit: 200,
        cabinet_id: identity.cabinetId,
        user_id: identity.userId,
        isAdmin: identity.isAdmin,
      });
      const q = query.trim().toLowerCase();
      const hits: DossierHit[] = res.data
        .filter((c) =>
          q.length === 0
            ? true
            : `${c.reference} ${c.client_name} ${c.matter}`.toLowerCase().includes(q),
        )
        .slice(0, limit ?? 5)
        .map((c) => ({
          id: c.id,
          title: c.reference,
          clientName: c.client_name,
          snippet: c.matter,
        }));
      // Pièces matchantes par dossier, avec citation vérifiable imposée au modèle.
      // SÉCURITÉ : les caseId viennent de ctx.cases.list (déjà scopé cabinet) — on
      // n'interroge jamais l'index documentaire (partagé) hors de ces dossiers.
      // Requête vide = simple listing → on n'interroge pas l'index.
      if (q.length > 0) {
        await Promise.all(
          hits.map(async (hit) => {
            // Une requête utilisateur peut casser la syntaxe MATCH de FTS5 → pièces
            // absentes plutôt qu'outil en échec.
            const found = await evidence
              .retrieve({ caseId: hit.id, question: query, limit: 3 })
              .catch(() => []);
            if (found.length > 0) {
              hit.pieces = found.map(
                (p): DossierPieceHit => ({
                  documentId: p.documentId,
                  sourceLabel: p.sourceLabel,
                  pageRange: p.pageRange,
                  headingPath: p.headingPath,
                  snippet: p.snippet,
                  citation: formatPieceCitation(p.sourceLabel, p.pageRange),
                }),
              );
            }
          }),
        );
      }
      return hits;
    },

    async createDossier({ title, clientName }) {
      const created = await ctx.cases.create({
        reference: title.slice(0, 64),
        client_name: (clientName ?? title).slice(0, 255),
        matter: "",
        sensitivity: "medium",
        jurisdiction_id: null,
        cabinet_id: identity.cabinetId,
        created_by_id: identity.userId,
      });
      return { id: created.id, title: created.reference };
    },

    getCaseBrief: ({ caseId }) => loadCaseBrief(ctx, identity, caseId, documentOptions.dataDir),

    async searchCurrentCasePieces({ caseId, query, limit }) {
      const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
      if (!found) return { count: 0, results: [], message: "Cette affaire est introuvable." };
      const foundPieces = await evidence
        .retrieve({ caseId, question: query, limit: limit ?? 5 })
        .catch(() => []);
      const results = foundPieces.map(
        (p): DossierPieceHit => ({
          documentId: p.documentId,
          sourceLabel: p.sourceLabel,
          pageRange: p.pageRange,
          headingPath: p.headingPath,
          snippet: p.snippet,
          citation: formatPieceCitation(p.sourceLabel, p.pageRange),
        }),
      );
      return {
        count: results.length,
        results,
        ...(results.length === 0
          ? { message: "Aucune pièce de cette affaire ne correspond." }
          : {}),
      };
    },

    async readCasePiece({ caseId, piece, part }): Promise<CasePieceRead> {
      const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
      if (!found) return { found: false, message: "Cette affaire est introuvable.", available: [] };
      const { data: docs } = await listCaseDocuments({
        caseId,
        cabinetId: identity.cabinetId,
        dataDir: documentOptions.dataDir,
        cases: ctx.cases,
      });
      const wanted = piece.trim();
      const lower = wanted.toLowerCase();
      const match =
        docs.find((d) => d.id === wanted) ??
        docs.find((d) => d.name.toLowerCase() === lower) ??
        (() => {
          const partial = docs.filter((d) => d.name.toLowerCase().includes(lower));
          return partial.length === 1 ? partial[0] : undefined;
        })();
      if (!match) {
        return {
          found: false,
          // Jamais l'argument du modèle recopié : il deviendrait une « source » de citation.
          message: "Aucune pièce ne correspond à cette référence.",
          available: docs.map((d) => d.name).sort((a, b) => a.localeCompare(b, "fr")),
        };
      }
      const { content, truncated } = await getCaseDocumentContent({
        caseId,
        cabinetId: identity.cabinetId,
        documentId: match.id,
        dataDir: documentOptions.dataDir,
        cases: ctx.cases,
      });
      const partCount = Math.max(1, Math.ceil(content.length / PIECE_READ_CHARS));
      const current = Math.min(Math.max(part ?? 1, 1), partCount);
      return {
        found: true,
        documentId: match.id,
        sourceLabel: match.name,
        part: current,
        partCount,
        text: content.slice((current - 1) * PIECE_READ_CHARS, current * PIECE_READ_CHARS),
        citation: formatPieceCitation(match.name, null),
        truncated,
      };
    },

    async createDocument({ dossierId, title, body }) {
      const filename = `${title}.md`.replace(/[\\/]/g, "-");
      const outcome = await handleUploadCaseDocument(
        dossierId,
        Buffer.from(body, "utf8"),
        filename,
        bearer,
        ctx,
        documentOptions,
      );
      if (!("ok" in outcome) || outcome.ok !== true) {
        throw new Error("Échec de création du document dans le dossier.");
      }
      const created = outcome.body.data.find((d) => d.name === filename);
      // HONNÊTETÉ : si l'ingestion a silencieusement ignoré le fichier (data
      // vide / nom absent), on REFUSE d'inventer un id — sinon le modèle
      // annonce à l'avocat un document qui n'existe pas (même garde que
      // l'attachment-adapter côté client).
      if (!created) {
        throw new Error(`Le document « ${filename} » n'a pas pu être enregistré dans le dossier.`);
      }
      return {
        id: created.id,
        dossierId,
        title,
        preview: body.slice(0, 280),
      };
    },
  };
}

/**
 * Deps réelles de l'outil `rechercher_web`. Le moteur est choisi selon le réglage
 * du cabinet (`ctx.webSearchSettings`) :
 * - défaut : **DuckDuckGo** (gratuit, sans clé) — la recherche web est donc toujours
 *   disponible, sans configuration.
 * - **Perplexity** si le cabinet a posé sa clé (ou, à défaut, env PERPLEXITY_API_KEY).
 * - sanitize : sanitizePrompt (redaction PII déterministe, sans rewriter LLM en v1).
 *   `buildWebSearchTool` applique le garde PII avant tout appel, DDG comme Perplexity.
 */
export function liveWebSearchTool(
  ctx: PraxiaHandlerContext,
  identity: PraxiaIdentity,
): WebSearchToolDeps {
  if (webToolsDisabled()) throw new Error("recherche web coupée (PRAXIA_DISABLE_WEB_TOOLS=1)");
  const s = ctx.webSearchSettings?.get({ cabinet_id: identity.cabinetId }) ?? {
    provider: "duckduckgo" as const,
    perplexityKey: null,
  };
  const envKey = process.env.PERPLEXITY_API_KEY;
  const perplexityKey = s.provider === "perplexity" ? (s.perplexityKey ?? envKey ?? null) : null;
  if (perplexityKey) {
    return {
      engine: "Perplexity",
      sanitize: (query) => sanitizePrompt(query),
      search: (query, signal) => abortable(new PerplexitySearch({ apiKey: perplexityKey }).search(query), signal),
    };
  }
  return {
    engine: "DuckDuckGo",
    sanitize: (query) => sanitizePrompt(query),
    search: (query, signal) => abortable(new DuckDuckGoSearch().search(query), signal),
  };
}

export interface LiveDeepResearchConfig {
  ctx: PraxiaHandlerContext;
  identity: PraxiaIdentity;
  scope: AgentScope;
  dataDir: string;
}

/**
 * Assemble le `run` réel de l'outil `recherche_approfondie` sur les vrais services :
 * - llm        : ctx.chatLlm ?? ctx.llm (moteur du chat d'affaire) — planifie les sous-recherches.
 * - retrieveDocs : évidence documentaire du contexte (hybride FTS5+vecteurs+reranker
 *   en prod, même moteur que le chat OpenAI ; pas de réseau), repli FTS5 local sinon.
 * - retrieveLegal : ctx.legalKnowledge.search (pack juridique local), scopé par la
 *   juridiction du dossier. ctx.legalKnowledge.search renvoie `unknown` côté contrat
 *   PraxiaHandlerContext mais c'est en réalité `LegalSearchHit[]` (searchLegalPack).
 * Aucun egress hors du moteur de chat choisi par le cabinet. Le `run` n'est invoqué que dossier ouvert (garde dans
 * buildDeepResearchTool), d'où l'usage non-null de scope.caseId.
 */
export function liveDeepResearchTool(cfg: LiveDeepResearchConfig): DeepResearchToolDeps["run"] {
  const { ctx, identity, scope, dataDir } = cfg;
  const evidence = resolveEvidence(ctx, dataDir);
  const legalKnowledge = ctx.legalKnowledge;

  return async ({ question, signal }) => {
    const caseId = scope.caseId;
    const chatLlm = ctx.chatLlm ?? ctx.llm;
    if (!caseId || !chatLlm) return { sources: [] as PraxiaSource[] };
    // « Arrêter » : chaque étape s'arrête au prochain point d'attente ; l'appel du modèle reçoit le signal.
    const llm = {
      chat: async (input: Parameters<typeof chatLlm.chat>[0]) => {
        throwIfStopped(signal);
        const res = await chatLlm.chat({ ...input, ...(signal ? { signal } : {}) });
        throwIfStopped(signal);
        return res;
      },
    };

    const caseFile = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
    // SÉCURITÉ (anti-IDOR) : dossier introuvable DANS CE CABINET → on s'arrête
    // ici, sans jamais interroger l'index documentaire (partagé entre cabinets,
    // filtré seulement par case_id). Sinon un caseId d'un autre cabinet ferait
    // fuiter des extraits de pièces.
    if (!caseFile) return { sources: [] as PraxiaSource[] };
    const jurisdictionId =
      typeof caseFile === "object" ? (caseFile as { jurisdiction_id?: unknown }).jurisdiction_id : null;

    return runDeepResearch({
      question,
      caseFile,
      llm,
      retrieveDocs: (query) => {
        throwIfStopped(signal);
        return abortable(evidence.retrieve({ caseId, question: query, limit: 5 }), signal);
      },
      retrieveLegal: async (query) => {
        throwIfStopped(signal);
        if (!legalKnowledge || typeof jurisdictionId !== "string") return [];
        // Serveur seul pour la France : la recherche approfondie ne lit pas le pack local quand la recherche en
        // ligne est en service (il peut être périmé). Elle travaille alors sur les pièces du dossier seulement.
        if (!localPackAllowed(jurisdictionId, ctx.remoteLegalSearch)) return [];
        return (await legalKnowledge.search({ jurisdictionId, query, limit: 5 })) as LegalSearchHit[];
      },
      maxIters: 4,
    });
  };
}
