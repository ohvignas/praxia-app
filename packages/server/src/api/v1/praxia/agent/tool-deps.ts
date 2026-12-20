import type { LegalNavigationTools } from "../../../../legal-remote/navigation-agent";
import type { CaseBriefResult } from "./case-brief";

/**
 * Pièce du dossier remontée par la recherche (extrait citable). `citation` porte
 * le format imposé au modèle : `[Pièce: <sourceLabel> — p. <pageRange>]`
 * (sans « — p. X » quand la page est inconnue) — un avocat ne peut rien utiliser
 * qu'il ne peut pas vérifier.
 */
export interface DossierPieceHit {
  /** Identifiant de la pièce (consommé par les citations cliquables). */
  documentId: string;
  sourceLabel: string;
  pageRange: string | null;
  headingPath: string[];
  snippet: string;
  citation: string;
}

/** Taille (caractères) d'une partie de pièce renvoyée par `readCasePiece`. */
export const PIECE_READ_CHARS = 6000;

/** Résultat de la lecture d'une pièce (par parties de `PIECE_READ_CHARS`). */
export type CasePieceRead =
  | {
      found: true;
      documentId: string;
      sourceLabel: string;
      part: number;
      partCount: number;
      text: string;
      citation: string;
      /** Vrai si la pièce dépasse la limite de lecture : la fin n'est pas disponible. */
      truncated: boolean;
    }
  | { found: false; message: string; available: string[] };

export interface DossierHit {
  id: string;
  title: string;
  clientName?: string;
  snippet?: string;
  /** Pièces du dossier qui matchent la requête (absent si requête vide). */
  pieces?: DossierPieceHit[];
}

export interface CreatedDossier {
  id: string;
  title: string;
}

export interface CreatedDocument {
  id: string;
  dossierId: string;
  title: string;
  preview: string;
}

/** Extrait du pack juridique installé (loi, règlement, arrêt…), pour citation. */
export interface LegalLibraryHit {
  /** Identifiant du document (serveur juridique) : à passer à `lire_article`. */
  id?: string;
  citation: string;
  title: string;
  snippet: string;
  url?: string;
  /** Numéro d'article officiel (serveur juridique). */
  articleNumber?: string;
}

/** Article entier lu sur le serveur juridique (outil `lire_article`). */
export type LegalArticleRead =
  | {
      found: true;
      id: string;
      /** Identifiant Légifrance (`LEGIARTI…`), `null` s'il n'est pas connu. */
      legifranceId: string | null;
      citation: string;
      title: string;
      articleNumber?: string;
      /** Date de début de la version servie (AAAA-MM-JJ). */
      versionDate: string | null;
      url: string;
      text: string;
      /** Vrai si l'article dépasse la limite de lecture : la fin manque. */
      truncated: boolean;
      notice?: string;
    }
  | {
      found: false;
      message: string;
      /**
       * Motif brut de l'échec quand il vient du serveur juridique (`not_found`, `rate_limited`, `unreachable`…) :
       * l'écran distingue « introuvable » d'une panne. Absent : l'identifiant n'est pas lisible par l'app.
       */
      failure?: string;
      /** Délai annoncé par le serveur sur un 429, en secondes. */
      retryAfterSec?: number;
    };

/** Fil email trouvé par la recherche (résultat compact pour l'agent). */
export interface EmailHit {
  threadId: string;
  subject: string;
  snippet: string | null;
  from: string | null;
  date: string;
  unread: boolean;
}

/** Détail d'un fil email (messages en texte brut, tronqués pour le contexte LLM). */
export interface EmailThreadDetail {
  subject: string;
  messages: Array<{ from: string; date: string; text: string }>;
}

/**
 * Adaptateur entre les outils de l'agent et les services métier réels.
 * Implémenté par `liveAgentToolDeps(ctx)` ; mocké dans les tests.
 */
/** Outils de navigation de la bibliothèque en ligne (voir `legal-remote/navigation-agent.ts`). */
export type LegalNavigationDeps = LegalNavigationTools;

export interface AgentToolDeps {
  searchDossiers: (input: { query: string; limit?: number }) => Promise<DossierHit[]>;
  createDossier: (input: { title: string; clientName?: string }) => Promise<CreatedDossier>;
  createDocument: (input: { dossierId: string; title: string; body: string }) => Promise<CreatedDocument>;
  getCaseBrief: (input: { caseId: string }) => Promise<CaseBriefResult>;
  searchCurrentCasePieces: (input: {
    caseId: string;
    query: string;
    limit?: number;
  }) => Promise<{ count: number; results: DossierPieceHit[]; message?: string }>;
  /**
   * Lit le texte d'une pièce de l'affaire (id exact, nom de fichier, ou sous-chaîne unique),
   * par parties de `PIECE_READ_CHARS`. Scopé cabinet.
   */
  readCasePiece: (input: { caseId: string; piece: string; part?: number }) => Promise<CasePieceRead>;
  /**
   * Recherche dans le pack juridique installé (RAG legal). Présent uniquement quand
   * une juridiction est en portée (chat « bibliothèque » ou dossier juridictionné).
   */
  searchLegalLibrary?: (input: { query: string; limit?: number }) => Promise<LegalLibraryHit[]>;
  /**
   * Vrai quand le palier jurisprudence (case_law) est déclaré dans les paliers
   * additionnels mais que son search.sqlite n'est pas encore présent (encore en DL).
   * Utilisé pour ajouter un `coverageNotice` dans le résultat de l'outil et injecter
   * la consigne correspondante dans le system prompt.
   */
  legalCaseLawPending?: boolean;
  /**
   * Lecture d'un article entier sur le serveur juridique (outil `lire_article`). Présent seulement
   * avec la recherche distante ; sa sortie est une source de la garde des citations.
   */
  readLegalArticle?: (input: { id: string }) => Promise<LegalArticleRead>;
  /**
   * Navigation dans la bibliothèque en ligne (références, lot de recherches, lecture groupée, citations). Présent
   * seulement avec la recherche distante ; chaque sortie est une source de la garde des citations.
   */
  legalNavigation?: LegalNavigationDeps;
  /** Recherche dans les emails du cabinet. Présent uniquement si le store mail est monté. */
  searchEmails?: (input: { query: string; limit?: number }) => Promise<EmailHit[]>;
  /** Lit un fil email complet (scopé cabinet). Présent uniquement si le store mail est monté. */
  readEmailThread?: (input: { threadId: string }) => Promise<EmailThreadDetail | null>;
  /** Envoie un email depuis un compte connecté. Présent uniquement si le store mail est monté. */
  sendEmail?: (input: {
    to: string[];
    subject: string;
    text: string;
    accountId?: string;
  }) => Promise<{ ok: true }>;
}
