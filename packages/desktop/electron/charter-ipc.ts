// Charte d'utilisation côté processus principal : acceptation horodatée (fichier `charter-acceptance.json` du
// dossier userData, mode 600) et copie PDF. L'horodatage vient du principal, jamais du renderer.
// Sans dépendance à Electron : fichier, horloge et production du PDF sont injectés (testable hors Electron).
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readFile, rm } from "node:fs/promises";
import path from "node:path";

import { CURRENT_CHARTER } from "./charter-current";
import type { SecureIpc } from "./ipc-guard";

export const CHARTER_ACCEPTANCE_FILE = "charter-acceptance.json";

export interface StoredCharterAcceptance {
  name: string;
  /** ISO 8601 (UTC), posé par le principal. */
  acceptedAt: string;
  version: string;
  textSha256: string;
  /** Posé à la fin de l'accueil : l'acceptation ne se révoque plus depuis l'app. */
  finalizedAt?: string;
}

export interface CharterSection {
  title: string;
  body: string;
}

export interface CharterIpcDeps {
  /** Contenu du fichier d'acceptation, `null` s'il n'existe pas. */
  readFile(): Promise<string | null>;
  /** Écrit le fichier d'acceptation (mode 600). */
  writeFile(content: string): Promise<void>;
  /** Supprime le fichier d'acceptation (absent : rien à faire). */
  removeFile(): Promise<void>;
  now(): Date;
  /** Imprime ce HTML statique en PDF (fenêtre cachée, pied de page `footerTemplate`) et propose de l'enregistrer. */
  savePdf(doc: CharterCopyDocument): Promise<{ saved: boolean; path?: string }>;
  /** Appelé après chaque finalisation réussie (fin de l'accueil). */
  onFinalized?(): void;
  /** Charte en vigueur (version + empreinte du texte affiché) ; défaut : `CURRENT_CHARTER`. Rien d'autre ne s'accepte. */
  current?(): { version: string; textSha256: string };
}

export interface CharterCopyDocument {
  html: string;
  /** Pied de page de `printToPDF` : empreinte sha256 du texte, en petit, sur chaque page. */
  footerTemplate: string;
}

/**
 * Écrit `data` dans `file` en mode 600, sans jamais suivre de lien symbolique : un lien est refusé (lstat, puis
 * O_NOFOLLOW contre une course), et les droits sont reposés sur le descripteur ouvert, même si le fichier existait.
 */
export async function writePrivateFileNoFollow(file: string, data: string | Uint8Array): Promise<void> {
  let existing: Awaited<ReturnType<typeof lstat>> | null = null;
  try {
    existing = await lstat(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  if (existing && !existing.isFile()) throw new Error("Écriture refusée : ce chemin n'est pas un fichier ordinaire.");
  const handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
  try {
    await handle.writeFile(data);
    await handle.chmod(0o600);
  } finally {
    await handle.close();
  }
}

/** Fichier d'acceptation dans `dir` (userData) : lecture nulle s'il manque, écriture en mode 600, suppression. */
export function createCharterFileStore(dir: string): Pick<CharterIpcDeps, "readFile" | "writeFile" | "removeFile"> {
  const file = path.join(dir, CHARTER_ACCEPTANCE_FILE);
  return {
    readFile: async () => {
      try {
        return await readFile(file, "utf8");
      } catch {
        return null;
      }
    },
    writeFile: (content) => writePrivateFileNoFollow(file, content),
    removeFile: async () => {
      await rm(file, { force: true });
    },
  };
}

const SHA256 = /^[0-9a-f]{64}$/;
const VERSION = /^[0-9A-Za-z.-]{1,20}$/;

/** Acceptation lue du fichier ; `null` s'il est absent, corrompu ou incomplet. */
export function parseStored(raw: string | null): StoredCharterAcceptance | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredCharterAcceptance> | null;
    if (
      typeof v?.name === "string" &&
      v.name.length > 0 &&
      typeof v.acceptedAt === "string" &&
      !Number.isNaN(Date.parse(v.acceptedAt)) &&
      typeof v.version === "string" &&
      typeof v.textSha256 === "string" &&
      SHA256.test(v.textSha256)
    ) {
      const base = { name: v.name, acceptedAt: v.acceptedAt, version: v.version, textSha256: v.textSha256 };
      return typeof v.finalizedAt === "string" ? { ...base, finalizedAt: v.finalizedAt } : base;
    }
  } catch {
    /* fichier corrompu : aucune acceptation */
  }
  return null;
}

function parseAccept(input: unknown): { name: string; version: string; textSha256: string } {
  const v = input as { name?: unknown; version?: unknown; textSha256?: unknown } | null;
  const name = typeof v?.name === "string" ? v.name.trim() : "";
  if (name.length === 0 || name.length > 200) throw new Error("Nom invalide.");
  if (typeof v?.version !== "string" || !VERSION.test(v.version)) throw new Error("Version de la charte invalide.");
  if (typeof v.textSha256 !== "string" || !SHA256.test(v.textSha256)) throw new Error("Empreinte de la charte invalide.");
  return { name, version: v.version, textSha256: v.textSha256 };
}

function parseSections(input: unknown): CharterSection[] | null {
  const raw = (input as { sections?: unknown } | null)?.sections;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) return null;
  const out: CharterSection[] = [];
  for (const s of raw) {
    const o = s as { title?: unknown; body?: unknown } | null;
    if (typeof o?.title !== "string" || typeof o.body !== "string" || o.title.length > 500 || o.body.length > 20_000) return null;
    out.push({ title: o.title, body: o.body });
  }
  return out;
}

/** Même texte canonique que le renderer (`charterCanonicalText`). */
function canonicalSha256(sections: CharterSection[]): string {
  const text = sections.map((s) => `${s.title}\n${s.body}`).join("\n\n");
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** « 25/11/2026 à 14 h 32 », dans le fuseau du poste. */
function frDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const [hh, mm] = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).split(":");
  return `${date} à ${hh} h ${mm}`;
}

/**
 * Copie de la charte acceptée : la feuille (HTML statique, aucun script) terminée par le cartouche rempli
 * (« Lu et approuvé », nom, date et heure, version), et l'empreinte sha256 en petit en pied de chaque page.
 */
export function charterCopyDocument(sections: CharterSection[], acceptance: StoredCharterAcceptance): CharterCopyDocument {
  const name = escapeHtml(acceptance.name);
  const when = escapeHtml(frDateTime(acceptance.acceptedAt));
  const version = escapeHtml(acceptance.version);
  const body = sections.map((s) => `<h2>${escapeHtml(s.title)}</h2>\n<p>${escapeHtml(s.body)}</p>`).join("\n");
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Charte d'usage et conditions de Praxia</title>
<style>
@page{size:A4}
body{font-family:Inter,-apple-system,Helvetica,Arial,sans-serif;font-size:10.5pt;line-height:1.5;margin:0;color:#111}
.entete{display:flex;justify-content:space-between;border-bottom:1px solid #bbb;padding-bottom:4pt;font-size:8.5pt;color:#555}
.entete strong{color:#111}
h2{font-size:11pt;margin:14pt 0 3pt}
p{margin:0}
.cartouche{margin-top:24pt;border:1px solid #333;padding:12pt 14pt;break-inside:avoid}
.cartouche .titre{font-size:8.5pt;letter-spacing:.06em;text-transform:uppercase;color:#555;margin-bottom:8pt}
.cartouche .ligne{display:flex;gap:8pt;align-items:baseline;margin-top:6pt;font-size:9.5pt}
.cartouche .ligne span:first-child{color:#555;min-width:52pt}
.cartouche .ligne span:last-child{flex:1;border-bottom:1px solid #999;padding-bottom:1pt}
.mention{margin-top:12pt;font-style:italic;font-size:13pt}
.note{margin-top:8pt;font-size:8.5pt;color:#555}
</style></head>
<body>
<div class="entete"><strong>Charte d'usage et conditions de Praxia</strong><span>Version ${version}</span></div>
${body}
<div class="cartouche">
<div class="titre">Lu et approuvé</div>
<div class="ligne"><span>Nom</span><span>${name}</span></div>
<div class="ligne"><span>Date</span><span>${when}</span></div>
<p class="mention">Lu et approuvé — ${name} — ${when}</p>
<p class="note">Acceptation horodatée enregistrée sur ce Mac. Version ${version} de la charte.</p>
</div>
</body></html>`;
  const footerTemplate = `<div style="width:100%;padding:0 12mm;display:flex;justify-content:space-between;font-family:Menlo,monospace;font-size:6pt;color:#666"><span>Empreinte SHA-256 du texte : ${escapeHtml(acceptance.textSha256)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
  return { html, footerTemplate };
}

export function registerCharterIpc(ipc: Pick<SecureIpc, "handle">, deps: CharterIpcDeps): void {
  const read = async () => parseStored(await deps.readFile().catch(() => null));
  const current = deps.current ?? (() => CURRENT_CHARTER);
  const isCurrent = (c: { version: string; textSha256: string }) => {
    const want = current();
    return c.version === want.version && c.textSha256 === want.textSha256;
  };

  // Le renderer donne la version et l'empreinte du texte qu'il affiche : une acceptation d'un autre texte ne vaut plus.
  ipc.handle("praxia:charter-status", async (_event, current: unknown) => {
    const c = current as { version?: unknown; textSha256?: unknown } | null;
    if (typeof c?.version !== "string" || typeof c.textSha256 !== "string") return null;
    const stored = await read();
    return stored && stored.version === c.version && stored.textSha256 === c.textSha256 ? stored : null;
  });

  ipc.handle("praxia:charter-accept", async (_event, input: unknown) => {
    const valid = parseAccept(input);
    // Seule la charte en vigueur s'accepte : une autre version ou empreinte (même bien formée) est refusée.
    if (!isCurrent(valid)) throw new Error("Cette version de la charte n'est pas celle en vigueur.");
    // Accueil terminé pour CE texte : l'acceptation finalisée ne se réécrit plus (sinon `finalizedAt` disparaîtrait
    // et elle redeviendrait révocable). Le renderer reçoit l'acceptation en vigueur. Un texte ou une version
    // différents sont une nouvelle acceptation, à finaliser de nouveau.
    const existing = await read();
    if (existing?.finalizedAt && existing.version === valid.version && existing.textSha256 === valid.textSha256) return existing;
    const stored: StoredCharterAcceptance = { name: valid.name, acceptedAt: deps.now().toISOString(), version: valid.version, textSha256: valid.textSha256 };
    await deps.writeFile(JSON.stringify(stored));
    return stored;
  });

  ipc.handle("praxia:save-charter-copy", async (_event, input: unknown) => {
    const sections = parseSections(input);
    const acceptance = await read();
    if (!sections || !acceptance || canonicalSha256(sections) !== acceptance.textSha256) {
      return { saved: false as const, reason: "not_accepted" as const };
    }
    return deps.savePdf(charterCopyDocument(sections, acceptance));
  });

  // « Annuler » de l'accueil : supprime l'acceptation, seulement tant que l'accueil n'est pas terminé.
  ipc.handle("praxia:charter-revoke", async () => {
    const stored = await read();
    if (!stored) return { revoked: false as const, reason: "none" as const };
    if (stored.finalizedAt) return { revoked: false as const, reason: "onboarding_done" as const };
    await deps.removeFile();
    return { revoked: true as const };
  });

  // Fin de l'accueil : l'acceptation est close, plus de révocation depuis l'app.
  ipc.handle("praxia:charter-finalize", async () => {
    const stored = await read();
    if (!stored || !isCurrent(stored)) return { finalized: false as const };
    if (!stored.finalizedAt) await deps.writeFile(JSON.stringify({ ...stored, finalizedAt: deps.now().toISOString() }));
    deps.onFinalized?.();
    return { finalized: true as const };
  });
}
