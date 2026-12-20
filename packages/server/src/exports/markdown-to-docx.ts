// Moteur d'export Word : Markdown (mdast) -> .docx. Réutilisé par les conclusions
// et par tous les documents libres (courriers, chronologies, etc.).
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from "docx";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

export type DocxHeader = {
  cabinetName: string;
  caseReference: string;
  court: string | null;
  clientName: string;
  clientRole: "demandeur" | "defendeur" | "autre" | null;
  opposingParty: string | null;
  opposingCounsel: string | null;
  title: string;
};

export interface MarkdownToDocxInput {
  markdown: string;
  header: DocxHeader;
  /** Numéro de source `[n]` -> libellé de pièce (« Pièce n° 3 »). Absent = source à vérifier. */
  citationLabels: Record<number, string>;
  /** Faux : `[n]` reste du texte littéral (bordereau, où un libellé peut contenir des crochets). Défaut : vrai. */
  resolveCitations?: boolean;
}

/** Sous-ensemble de mdast utilisé ici (les types @types/mdast ne sont pas une dépendance directe). */
interface MdNode {
  type: string;
  value?: string;
  depth?: number;
  ordered?: boolean;
  start?: number | null;
  referenceType?: string;
  label?: string | null;
  identifier?: string;
  url?: string;
  align?: Array<"left" | "right" | "center" | null> | null;
  children?: MdNode[];
}

const FONT = "Times New Roman";
const BODY_SIZE = 24; // demi-points : 12 pt
const LINE_115 = 276; // interligne 1,15 (240 = simple)
const MARGIN_25CM = 1417; // 2,5 cm en twips
const INDENT_STEP = 720;
const UNVERIFIED_SOURCE = "[source à vérifier]";
/** Un groupe entre crochets ne contenant que chiffres, espaces, virgules, points-virgules et tirets. */
const BRACKET_GROUP = /\[[\d\s,;\u2013-]{1,60}\]/g;
const NUMBER = /^\d{1,5}$/;
const MAX_RANGE = 100;
const PIECE_LABEL = /^Pièce n° (\d+)$/;
const BULLET_REF = "praxia-bullet";
const ORDERED_REF = "praxia-ordered";

const ROLE_LABEL: Record<NonNullable<DocxHeader["clientRole"]>, string> = {
  demandeur: "demandeur",
  defendeur: "défendeur",
  autre: "autre partie",
};

interface InlineStyle {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
  code?: boolean;
}

interface RenderState {
  labels: Record<number, string>;
  resolveCitations: boolean;
  orderedInstances: number;
  /** Premiers numéros (> 1) rencontrés : une définition de numérotation par valeur. */
  orderedStarts: Set<number>;
}

/** Référence de numérotation d'une liste ordonnée qui commence à `start`. */
function orderedRef(start: number): string {
  return start > 1 ? `${ORDERED_REF}-${start}` : ORDERED_REF;
}

/** Numéros cités par un run de citations, dans l'ordre, sans doublon ; `null` = plage inexploitable. */
function citedNumbers(run: string): Array<number | null> {
  const out: Array<number | null> = [];
  for (const group of run.matchAll(/\[([^\]]+)\]/g)) {
    const body = group[1] ?? "";
    const parts = body.split(/[,;]/);
    for (const part of parts) {
      const range = /^\s*(\d+)\s*[-\u2013]\s*(\d+)\s*$/.exec(part);
      if (range) {
        const a = Number(range[1]);
        const b = Number(range[2]);
        if (a <= b && b - a <= MAX_RANGE) for (let n = a; n <= b; n += 1) out.push(n);
        else out.push(null);
      } else {
        out.push(Number(part.trim()));
      }
    }
  }
  return out;
}

function citationRunText(run: string, labels: Record<number, string>): string {
  const resolved: string[] = [];
  let unresolved = false;
  for (const n of citedNumbers(run)) {
    const label = n === null ? undefined : labels[n];
    if (label === undefined) unresolved = true;
    else if (!resolved.includes(label)) resolved.push(label);
  }
  if (resolved.length === 0) return UNVERIFIED_SOURCE;
  const suffix = unresolved ? " ; source à vérifier" : "";
  const numbers = resolved.map((l) => PIECE_LABEL.exec(l)?.[1]);
  if (resolved.length === 1) return `(${resolved[0]}${suffix})`;
  if (numbers.every((n) => n !== undefined)) {
    const list = numbers.slice(0, -1).join(", ");
    return `(Pièces n° ${list} et ${numbers[numbers.length - 1]}${suffix})`;
  }
  return `(${resolved.join(" ; ")}${suffix})`;
}

function isCitationGroup(group: string): boolean {
  return group
    .slice(1, -1)
    .split(/[,;]/)
    .every((part) => {
      const bounds = part.split(/[-\u2013]/).map((b) => b.trim());
      return bounds.length <= 2 && bounds.every((b) => NUMBER.test(b));
    });
}

/** Remplace chaque suite de citations collées (au plus un espace entre elles) par une seule parenthèse. */
function citationText(raw: string, labels: Record<number, string>, resolve = true): string {
  if (!resolve) return raw;
  const groups = [...raw.matchAll(BRACKET_GROUP)].filter((m) => isCitationGroup(m[0]));
  if (groups.length === 0) return raw;
  let out = "";
  let cursor = 0;
  let i = 0;
  while (i < groups.length) {
    const first = groups[i] as RegExpMatchArray;
    let end = (first.index ?? 0) + first[0].length;
    let run = first[0];
    let next = groups[i + 1];
    while (next && (next.index ?? 0) - end <= 1 && /^\s?$/.test(raw.slice(end, next.index))) {
      run += next[0];
      end = (next.index ?? 0) + next[0].length;
      i += 1;
      next = groups[i + 1];
    }
    out += raw.slice(cursor, first.index) + citationRunText(run, labels);
    cursor = end;
    i += 1;
  }
  return out + raw.slice(cursor);
}

/**
 * `[1]` suivi d'une définition `[1]: …` devient un nœud linkReference : on le ramène à son
 * texte brut pour qu'il passe par la règle de citation, et on recolle les textes voisins
 * (sinon `[2]` + `[1]` ne seraient pas fusionnés).
 */
function coalesceText(nodes: MdNode[]): MdNode[] {
  const out: MdNode[] = [];
  for (const node of nodes) {
    const plain: MdNode =
      node.type === "linkReference" && node.referenceType === "shortcut"
        ? { type: "text", value: `[${node.label ?? ""}]` }
        : node;
    const last = out[out.length - 1];
    if (plain.type === "text" && last?.type === "text") {
      out[out.length - 1] = { type: "text", value: `${last.value ?? ""}${plain.value ?? ""}` };
    } else {
      out.push(plain);
    }
  }
  return out;
}

/** Options de run sans clé `undefined` (exactOptionalPropertyTypes). */
function fmt(style: InlineStyle) {
  return {
    ...(style.bold ? { bold: true } : {}),
    ...(style.italics ? { italics: true } : {}),
    ...(style.strike ? { strike: true } : {}),
  };
}

function inlineRuns(nodes: MdNode[], state: RenderState, style: InlineStyle = {}): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  for (const node of coalesceText(nodes)) {
    switch (node.type) {
      case "text":
        runs.push(
          new TextRun({
            text: citationText((node.value ?? "").replace(/\s*\n\s*/g, " "), state.labels, state.resolveCitations),
            ...fmt(style),
          }),
        );
        break;
      case "strong":
        runs.push(...inlineRuns(node.children ?? [], state, { ...style, bold: true }));
        break;
      case "emphasis":
        runs.push(...inlineRuns(node.children ?? [], state, { ...style, italics: true }));
        break;
      case "delete":
        runs.push(...inlineRuns(node.children ?? [], state, { ...style, strike: true }));
        break;
      case "inlineCode":
        runs.push(new TextRun({ text: node.value ?? "", ...fmt(style), font: "Courier New" }));
        break;
      case "break":
        runs.push(new TextRun({ break: 1 }));
        break;
      default:
        // Lien, image, etc. : on garde le texte lisible, jamais l'URL ni du balisage brut.
        if (node.children) runs.push(...inlineRuns(node.children, state, style));
        else if (node.value) runs.push(new TextRun({ text: citationText(node.value, state.labels, state.resolveCitations), ...fmt(style) }));
    }
  }
  return runs;
}

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3] as const;

function renderBlocks(nodes: MdNode[], state: RenderState, indent: number): Array<Paragraph | Table> {
  const out: Array<Paragraph | Table> = [];
  for (const node of nodes) out.push(...renderBlock(node, state, indent));
  return out;
}

function renderBlock(node: MdNode, state: RenderState, indent: number): Array<Paragraph | Table> {
  const indentOption = indent > 0 ? { indent: { left: indent } } : {};
  switch (node.type) {
    case "heading": {
      const level = Math.min(Math.max(node.depth ?? 1, 1), 3);
      return [
        new Paragraph({
          heading: HEADINGS[level - 1] ?? HeadingLevel.HEADING_1,
          children: inlineRuns(node.children ?? [], state),
          keepNext: true,
          ...indentOption,
        }),
      ];
    }
    case "paragraph":
      return [
        new Paragraph({
          children: inlineRuns(node.children ?? [], state),
          alignment: AlignmentType.JUSTIFIED,
          ...indentOption,
        }),
      ];
    case "blockquote":
      return renderBlocks(node.children ?? [], state, indent + INDENT_STEP);
    case "code":
      return (node.value ?? "").split("\n").map(
        (line) => new Paragraph({ children: [new TextRun({ text: line, font: "Courier New" })], ...indentOption }),
      );
    case "definition":
      // `[1]: contrat.pdf` : on garde la ligne lisible (le numéro passe par la règle de citation).
      return [
        new Paragraph({
          children: [new TextRun({ text: citationText(`[${node.label ?? node.identifier ?? ""}]: ${node.url ?? ""}`, state.labels, state.resolveCitations) })],
          ...indentOption,
        }),
      ];
    case "thematicBreak":
      return [new Paragraph({ children: [], border: { bottom: { style: "single", size: 6, space: 1, color: "808080" } } })];
    case "list":
      return renderList(node, state, 0);
    case "table":
      return [renderTable(node, state)];
    default:
      // Nœud inconnu : on rend ses enfants plutôt que de perdre du texte.
      if (node.children) return renderBlocks(node.children, state, indent);
      if (node.value) return [new Paragraph({ children: [new TextRun({ text: citationText(node.value, state.labels, state.resolveCitations) })], ...indentOption })];
      return [];
  }
}

function renderList(list: MdNode, state: RenderState, level: number): Paragraph[] {
  const out: Paragraph[] = [];
  const ordered = list.ordered === true;
  // Une instance par liste ordonnée : la numérotation repart de son premier numéro
  // (« 2. » après un paragraphe reste « 2. »).
  const instance = ordered ? ++state.orderedInstances : 0;
  const start = ordered && typeof list.start === "number" && list.start > 1 ? Math.floor(list.start) : 1;
  if (start > 1) state.orderedStarts.add(start);
  const numbering = ordered
    ? { reference: orderedRef(start), level: Math.min(level, 2), instance }
    : { reference: BULLET_REF, level: Math.min(level, 2) };
  for (const item of list.children ?? []) {
    let first = true;
    for (const child of item.children ?? []) {
      if (child.type === "paragraph") {
        out.push(
          new Paragraph({
            children: inlineRuns(child.children ?? [], state),
            ...(first ? { numbering } : { indent: { left: INDENT_STEP * (level + 1) } }),
          }),
        );
        first = false;
      } else if (child.type === "list") {
        out.push(...renderList(child, state, level + 1));
      } else {
        out.push(...(renderBlock(child, state, INDENT_STEP * (level + 1)).filter((b) => b instanceof Paragraph)));
      }
    }
  }
  return out;
}

function renderTable(node: MdNode, state: RenderState): Table {
  const rows = (node.children ?? []).map(
    (row, rowIndex) =>
      new TableRow({
        tableHeader: rowIndex === 0,
        children: (row.children ?? []).map(
          (cell, colIndex) =>
            new TableCell({
              children: [
                new Paragraph({
                  children: inlineRuns(cell.children ?? [], state, rowIndex === 0 ? { bold: true } : {}),
                  alignment:
                    node.align?.[colIndex] === "center"
                      ? AlignmentType.CENTER
                      : node.align?.[colIndex] === "right"
                        ? AlignmentType.RIGHT
                        : AlignmentType.LEFT,
                }),
              ],
            }),
        ),
      }),
  );
  const line = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
  return new Table({
    rows,
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
  });
}

function centered(text: string, opts: { bold?: boolean; after?: number } = {}): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: opts.after ?? 0 },
    children: [new TextRun({ text, ...(opts.bold ? { bold: true } : {}) })],
  });
}

function headerBlock(header: DocxHeader): Paragraph[] {
  const out: Paragraph[] = [];
  const cabinet = header.cabinetName.trim();
  if (cabinet) out.push(new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: cabinet, bold: true })] }));
  if (header.court?.trim()) out.push(centered(header.court.trim(), { bold: true, after: 120 }));
  const role = header.clientRole ? ` (${ROLE_LABEL[header.clientRole]})` : "";
  out.push(centered(`POUR : ${header.clientName}${role}`));
  if (header.opposingParty?.trim()) out.push(centered(`CONTRE : ${header.opposingParty.trim()}`));
  if (header.opposingCounsel?.trim()) out.push(centered(`Avocat adverse : ${header.opposingCounsel.trim()}`));
  out.push(centered(`Référence : ${header.caseReference}`, { after: 240 }));
  if (header.title.trim()) out.push(centered(header.title.trim().toUpperCase(), { bold: true, after: 240 }));
  return out;
}

export async function markdownToDocx(input: MarkdownToDocxInput): Promise<Buffer> {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(input.markdown) as unknown as MdNode;
  const state: RenderState = { labels: input.citationLabels, resolveCitations: input.resolveCitations !== false, orderedInstances: 0, orderedStarts: new Set() };
  const body = renderBlocks(tree.children ?? [], state, 0);

  const font = { name: FONT };
  const headingRun = (size: number) => ({ font, size, bold: true, color: "000000" });
  const levels = (format: (typeof LevelFormat)[keyof typeof LevelFormat], text: (l: number) => string, start = 1) =>
    [0, 1, 2].map((level) => ({
      level,
      format,
      start,
      text: text(level),
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: INDENT_STEP * (level + 1), hanging: 360 } } },
    }));

  const doc = new Document({
    title: input.header.title,
    styles: {
      default: {
        document: {
          run: { font, size: BODY_SIZE },
          paragraph: { spacing: { line: LINE_115, after: 120 } },
        },
        heading1: { run: headingRun(28), paragraph: { spacing: { before: 360, after: 120 } } },
        heading2: { run: headingRun(26), paragraph: { spacing: { before: 240, after: 120 } } },
        heading3: { run: { ...headingRun(24), italics: true }, paragraph: { spacing: { before: 200, after: 80 } } },
      },
    },
    numbering: {
      config: [
        { reference: BULLET_REF, levels: levels(LevelFormat.BULLET, () => "•") },
        { reference: ORDERED_REF, levels: levels(LevelFormat.DECIMAL, (l) => `%${l + 1}.`) },
        ...[...state.orderedStarts].map((start) => ({
          reference: orderedRef(start),
          levels: levels(LevelFormat.DECIMAL, (l) => `%${l + 1}.`, start),
        })),
      ],
    },
    sections: [
      {
        properties: {
          page: { margin: { top: MARGIN_25CM, right: MARGIN_25CM, bottom: MARGIN_25CM, left: MARGIN_25CM } },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ children: ["Page ", PageNumber.CURRENT, " sur ", PageNumber.TOTAL_PAGES] }),
                ],
              }),
            ],
          }),
        },
        children: [...headerBlock(input.header), ...body],
      },
    ],
  });
  return Packer.toBuffer(doc);
}
