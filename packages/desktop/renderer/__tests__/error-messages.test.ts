import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "..");

/**
 * Tout le renderer (écrans, composants, hooks, `lib/`) : un message d'erreur passe par `messageUtilisateur`, jamais par
 * `err.message` (« 500 Internal Server Error for /v1/… », « Failed to fetch ») ni par `String(err)`.
 *
 * Toute lecture de `.message` est suspecte, quel que soit le nom de la variable (`(err as Error).message`,
 * `cause.message`…). Seules passent les lectures listées ci-dessous, fichier par fichier, avec leur raison : un nouvel
 * écran est couvert sans rien ajouter ici, et une nouvelle lecture doit être justifiée ici.
 */
const SCANNED = ["components", "routes", "hooks", "lib"];
/** Un fichier connu par dossier scruté. */
const PINNED: Record<string, string> = {
  components: "components/LegalPackUpdateBanner.tsx",
  routes: "routes/case-detail/PiecesTab.tsx",
  hooks: "hooks/useAgenda.ts",
  lib: "lib/agent/agent-error.ts",
};
/** Fichiers à la racine du renderer. */
const ROOT_FILES = ["App.tsx", "main.tsx"];

const ALLOWED: Record<string, { read: RegExp; why: string }[]> = {
  "components/assistant-ui/thread.tsx": [{ read: /\bs\.message\b/g, why: "message de la conversation (assistant-ui)" }],
  "components/assistant-ui/tools/CaseToolsUI.tsx": [
    { read: /\bs\.message\b/g, why: "message de la conversation (assistant-ui)" },
  ],
  "components/assistant-ui/tools/DeepResearchToolUI.tsx": [
    { read: /\{result\.message\}/g, why: "phrase rédigée par l'outil du serveur" },
  ],
  "components/assistant-ui/tools/WebSearchToolUI.tsx": [
    { read: /\{result\.message\}/g, why: "phrase rédigée par le moteur de recherche configuré" },
  ],
  "components/library/CitingDecisions.tsx": [{ read: /\{state\.message\}/g, why: "phrase filtrée par estPhraseLisible" }],
  "components/agent/PraxiaAgentRuntime.tsx": [{ read: /parseAgentError\(err\.message\)/g, why: "analyse du code" }],
  "routes/settings/ConnectAccountDialog.tsx": [{ read: /\/annulé\/\.test\(err\.message\)/g, why: "motif testé" }],
  "components/onboarding/steps/OnlineProviderPanel.tsx": [
    { read: /\(raw as \{ message\?: unknown \} \| null\)\?\.message/g, why: "phrase du serveur ou du principal, filtrée par estPhraseLisible" },
  ],
  "routes/settings/OnlineModelSection.tsx": [
    { read: /text: res\.message\b/g, why: "phrase rédigée par le serveur pour le test de connexion" },
    { read: /estPhraseLisible\(res\.message\) \? res\.message\b/g, why: "refus du modèle personnalisé rédigé par le serveur, filtré par estPhraseLisible" },
  ],
  "routes/case-detail/ConclusionsTab.tsx": [{ read: /\{failure\.message\}/g, why: "issu de describeGenerationError" }],
  "routes/case-detail/overview/AnalysisCard.tsx": [
    { read: /describeGenerationError\(error\)\.message/g, why: "message traduit" },
  ],
  "hooks/useLegalLibrarySearch.ts": [{ read: /setError\(view\.message\)/g, why: "issu de describeLegalSearchError" }],
  "hooks/useDownloadProgress.ts": [{ read: /packMessage\(p\.message\)/g, why: "filtré par estPhraseLisible" }],
  "lib/pieces-import.ts": [{ read: /err instanceof Error \? err\.message/g, why: "traducteur des refus d'import" }],
  "lib/agents/summarize.ts": [{ read: /\bo\.message\b/g, why: "texte de notification saisi par l'avocat" }],
  "lib/agents/node-config.ts": [{ read: /\bc\.message\b/g, why: "texte de notification saisi par l'avocat" }],
  "lib/agent/early-persist.ts": [
    { read: /\.\.\.message\b/g, why: "décomposition d'un objet message" },
    { read: /const \{ code, message \} = error as/g, why: "erreur persistée relue pour parseAgentError, pas affichée" },
  ],
  "lib/agent/thread-history-adapter.ts": [
    { read: /\b(?:decoded|item)\.message\b/g, why: "message de la conversation (historique)" },
  ],
  "lib/agent/agent-error.ts": [
    { read: /\bparsed\.message\b/g, why: "phrase rédigée par le serveur pour un code connu" },
    { read: /parseAgentError\(err\.message\)/g, why: "analyse du code" },
  ],
  "lib/api/user-message.ts": [
    { read: /`err\.message`/g, why: "documentation" },
    { read: /\.test\(err\.message\)/g, why: "motif testé" },
    { read: /estPhraseLisible\(err\.message\)\) return err\.message\.trim\(\)/g, why: "phrase lisible seulement" },
    { read: /new Error\(err\.message\.replace\(ENVELOPPE_IPC, ""\)\.replace\(CLASSE_IPC, ""\)\)/g, why: "enveloppe IPC retirée, la phrase repasse par messageUtilisateur" },
  ],
  "lib/api/chat.ts": [{ read: /body\?\.error\?\.message/g, why: "phrase du serveur, filtrée en aval" }],
  "lib/api/client.ts": [{ read: /body\.error\?\.message/g, why: "devient serverMessage, filtré par messageUtilisateur" }],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const ERR = String.raw`(?:err|error|e|ex|cause)`;
const RAW_MESSAGE = new RegExp(
  [
    String.raw`\.message\b`,
    // Mêmes lectures sous d'autres formes : `err["message"]`, `const { message } = err`.
    String.raw`\[\s*["'\x60]message["'\x60]\s*\]`,
    String.raw`\{[^{}]*\bmessage\b[^{}]*\}\s*=\s*\(?\s*${ERR}\b`,
    String.raw`\$\{res\.reason\}`,
    String.raw`\$\{${ERR}\}`,
    String.raw`String\(${ERR}\)`,
    // Texte d'erreur venu tel quel du processus principal.
    String.raw`set\w*\((?:result|res)\.error\)`,
  ].join("|"),
);

/** Emballer une valeur jetée en `Error` ne l'affiche pas. */
const WRAP = new RegExp(String.raw`new Error\(String\(${ERR}\)\)`, "g");

function offendingLines(file: string, code: string): string[] {
  let rest = code.replace(WRAP, "");
  for (const { read } of ALLOWED[file] ?? []) rest = rest.replace(read, "");
  return rest.split("\n").filter((line) => RAW_MESSAGE.test(line));
}

const FILES = [
  // Un dossier scruté absent fait échouer le test (readdirSync) : il faut le retirer de SCANNED, pas le sauter.
  ...SCANNED.flatMap((dir) => sourceFiles(join(ROOT, dir))).map((path) => relative(ROOT, path)),
  ...ROOT_FILES,
];

describe("messages d'erreur à l'écran", () => {
  it("parcourt bien le renderer, lib/ compris", () => {
    expect(FILES.length).toBeGreaterThan(250);
    // Un fichier épinglé par dossier scruté : la disparition (ou le vidage) d'un dossier se voit ici.
    expect(Object.keys(PINNED).sort()).toEqual([...SCANNED].sort());
    for (const file of Object.values(PINNED)) expect(FILES).toContain(file);
    expect(FILES).toContain("App.tsx");
    expect(FILES).toContain("main.tsx");
  });

  it.each(FILES)("%s n'affiche pas le message technique brut", (file) => {
    expect(offendingLines(file, readFileSync(join(ROOT, file), "utf8"))).toEqual([]);
  });

  it("chaque exception listée sert encore", () => {
    const stale = Object.entries(ALLOWED).flatMap(([file, reads]) => {
      const code = readFileSync(join(ROOT, file), "utf8");
      return reads.filter(({ read }) => !new RegExp(read.source).test(code)).map(({ why }) => `${file} : ${why}`);
    });
    expect(stale).toEqual([]);
  });

  it("le contrôle attrape un message brut, quel que soit le nom de la variable", () => {
    const probe = (line: string) => offendingLines("routes/x.tsx", line).length > 0;
    expect(probe("setActionError(err instanceof Error ? err.message : String(err));")).toBe(true);
    expect(probe("setActionError((err as Error).message);")).toBe(true);
    expect(probe("const cause = err as Error; setError(cause.message);")).toBe(true);
    expect(probe("setError(String(error));")).toBe(true);
    expect(probe("`Connexion impossible : ${err}`")).toBe(true);
    expect(probe("setStorageError(result.error);")).toBe(true);
    expect(probe('setError(err["message"]);')).toBe(true);
    expect(probe("const { message } = err as Error; setError(message);")).toBe(true);
    expect(probe("const { code, message } = error;")).toBe(true);
    expect(probe("const { code, message } = parseAgentError(raw);")).toBe(false);
    expect(probe("setActionError(messageUtilisateur(err));")).toBe(false);
    expect(probe("const e = err instanceof Error ? err : new Error(String(err));")).toBe(false);
  });
});
