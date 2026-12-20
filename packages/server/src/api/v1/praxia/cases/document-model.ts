export interface PraxiaDocumentBlock {
  id: string;
  documentId: string;
  pageNumber: number | null;
  kind: "heading" | "paragraph" | "table" | "list" | "image" | "metadata";
  text: string;
  markdown: string;
  bbox?: { left: number; top: number; width: number; height: number } | null;
  headingPath: string[];
}

export interface PraxiaDocumentChunk {
  id: string;
  caseId: string;
  documentId: string;
  sourceRootName: string;
  sourceRelativePath: string;
  pageStart: number | null;
  pageEnd: number | null;
  headingPath: string[];
  text: string;
  /**
   * Texte enrichi pour l'INDEXATION seulement (FTS5 + embedding) — ex. préfixe
   * « [Contexte: …] » du contextual retrieval. `text` reste le texte affiché.
   */
  indexText?: string;
  tokenEstimate: number;
  sha256: string;
}

export interface PraxiaEvidenceHit {
  chunkId: string;
  /** Dossier d'origine du hit. Défense en profondeur cross-case : la couche de
   *  fusion écarte tout hit tagué d'un AUTRE dossier que celui interrogé. */
  caseId?: string;
  documentId: string;
  sourceLabel: string;
  pageRange: string | null;
  headingPath: string[];
  snippet: string;
  score: number;
  retrievalMode: "fact" | "fts5" | "vector" | "hybrid" | "reranked";
}
