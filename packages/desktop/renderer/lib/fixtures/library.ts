export interface TocLeafFixture {
  kind: "leaf";
  /** Real document id used to fetch the article (distinct from the display ref). */
  documentId: string;
  /** Display badge (e.g. "art. 2"); may be empty when no article number. */
  articleRef: string;
  label: string;
  active?: boolean;
}

export interface TocBranchFixture {
  kind: "branch";
  label: string;
  expanded?: boolean;
  children: readonly TocNodeFixture[];
}

export type TocNodeFixture = TocLeafFixture | TocBranchFixture;

export interface LibraryArticleFixture {
  breadcrumb: readonly string[];
  category: string;
  title: string;
  statusBadge: { tone: "success"; label: string };
  statusDetail: string;
  paragraphs: readonly string[];
}

export interface LibraryFixture {
  toc: {
    title: string;
    rootNodes: readonly TocNodeFixture[];
    upToDateDate: string;
  };
  article: LibraryArticleFixture;
}

export const LIBRARY_FIXTURE: LibraryFixture = {
  toc: {
    title: "Code civil",
    upToDateDate: "20 mai 2026",
    rootNodes: [
      { kind: "branch", label: "Livre I : Des personnes", children: [] },
      { kind: "branch", label: "Livre II : Des biens", children: [] },
      {
        kind: "branch",
        label: "Livre III : Des manières d'acquérir la propriété",
        expanded: true,
        children: [
          { kind: "branch", label: "Titre I : Des successions", children: [] },
          {
            kind: "branch",
            label: "Titre III : Des sources d'obligations",
            expanded: true,
            children: [
              {
                kind: "branch",
                label: "Sous-titre I : Le contrat",
                expanded: true,
                children: [
                  { kind: "branch", label: "Chapitre I : Dispositions liminaires", children: [] },
                  {
                    kind: "branch",
                    label: "Chapitre II : La formation du contrat",
                    expanded: true,
                    children: [
                      {
                        kind: "branch",
                        label: "Section 2 : La validité du contrat",
                        expanded: true,
                        children: [
                          { kind: "leaf", documentId: "fixture-1128", articleRef: "art. 1128", label: "Conditions essentielles" },
                          { kind: "leaf", documentId: "fixture-1129", articleRef: "art. 1129", label: "Capacité de contracter" },
                          { kind: "leaf", documentId: "fixture-1130", articleRef: "art. 1130", label: "Vice du consentement", active: true },
                          { kind: "leaf", documentId: "fixture-1131", articleRef: "art. 1131", label: "Sanction du vice" },
                          { kind: "leaf", documentId: "fixture-1132", articleRef: "art. 1132", label: "Erreur" },
                          { kind: "leaf", documentId: "fixture-1133", articleRef: "art. 1133", label: "Sur les qualités essentielles" },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      { kind: "branch", label: "Livre IV : Des sûretés", children: [] },
    ],
  },
  article: {
    breadcrumb: ["Code civil", "Livre III", "Titre III", "Article 1130"],
    category: "Code civil · Article 1130",
    title: "Vice du consentement",
    statusBadge: { tone: "success", label: "En vigueur" },
    statusDetail: "Modifié par Ord. n°2016-131 du 10 février 2016, art. 2.",
    paragraphs: [
      "L'erreur, le dol et la violence vicient le consentement lorsqu'ils sont de telle nature que, sans eux, l'une des parties n'aurait pas contracté ou aurait contracté à des conditions substantiellement différentes.",
      "Leur caractère déterminant s'apprécie eu égard aux personnes et aux circonstances dans lesquelles le consentement a été donné.",
    ],
  },
};
