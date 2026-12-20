import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { IpcMain } from "electron";
import { describe, expect, it, vi } from "vitest";

import { APP_INDEX_URL } from "../electron/app-protocol";
import {
  CHARTER_ACCEPTANCE_FILE,
  charterCopyDocument,
  createCharterFileStore,
  writePrivateFileNoFollow,
  registerCharterIpc,
  type CharterIpcDeps,
  type StoredCharterAcceptance,
} from "../electron/charter-ipc";
import { createSecureIpc } from "../electron/ipc-guard";

const SECTIONS = [
  { title: "1. Objet", body: "Texte <b>un</b> & suite." },
  { title: "2. Responsabilité", body: "Texte deux." },
];
const SHA = createHash("sha256").update("1. Objet\nTexte <b>un</b> & suite.\n\n2. Responsabilité\nTexte deux.", "utf8").digest("hex");
const NOW = new Date("2026-11-25T09:30:00Z");

function harness(initial: StoredCharterAcceptance | null = null, extra: Partial<CharterIpcDeps> = {}) {
  let stored: string | null = initial ? JSON.stringify(initial) : null;
  let current = { version: "1.0", textSha256: SHA };
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const deps: CharterIpcDeps = {
    readFile: vi.fn(async () => stored),
    writeFile: vi.fn(async (content: string) => {
      stored = content;
    }),
    removeFile: vi.fn(async () => {
      stored = null;
    }),
    now: () => NOW,
    savePdf: vi.fn(async () => ({ saved: true as const, path: "/tmp/charte.pdf" })),
    current: () => current,
    ...extra,
  };
  registerCharterIpc({ handle: (ch, fn) => void handlers.set(ch, fn as never) }, deps);
  const call = (ch: string, ...args: unknown[]) => handlers.get(ch)!({}, ...args);
  return {
    deps,
    call,
    stored: () => stored,
    setCurrent: (next: { version: string; textSha256: string }) => {
      current = next;
    },
  };
}

/** « Relancer » : un nouveau principal qui relit le même fichier. */
function relaunch(stored: string | null) {
  return harness(stored === null ? null : (JSON.parse(stored) as StoredCharterAcceptance));
}

describe("charte : acceptation horodatée (processus principal)", () => {
  it("enregistre nom, horodatage du principal, version et sha ; le statut la relit", async () => {
    const h = harness();
    expect(await h.call("praxia:charter-status")).toBeNull();
    const saved = await h.call("praxia:charter-accept", { name: "  Jeanne Dupont ", version: "1.0", textSha256: SHA, acceptedAt: "1999-01-01T00:00:00Z" });
    expect(saved).toEqual({ name: "Jeanne Dupont", acceptedAt: "2026-11-25T09:30:00.000Z", version: "1.0", textSha256: SHA });
    expect(JSON.parse(h.stored()!)).toEqual(saved);
    expect(await h.call("praxia:charter-status", { version: "1.0", textSha256: SHA })).toEqual(saved);
  });

  it("texte ou version changés : le statut ne vaut plus, il faut accepter à nouveau", async () => {
    const h = harness();
    await h.call("praxia:charter-accept", { name: "Jeanne Dupont", version: "1.0", textSha256: SHA });
    const NEW_SHA = "c".repeat(64);
    expect(await h.call("praxia:charter-status", { version: "1.0", textSha256: NEW_SHA })).toBeNull();
    expect(await h.call("praxia:charter-status", { version: "1.1", textSha256: SHA })).toBeNull();
    expect(await h.call("praxia:charter-status")).toBeNull();
    h.setCurrent({ version: "1.1", textSha256: NEW_SHA });
    const again = await h.call("praxia:charter-accept", { name: "Jeanne Dupont", version: "1.1", textSha256: NEW_SHA });
    expect(await h.call("praxia:charter-status", { version: "1.1", textSha256: NEW_SHA })).toEqual(again);
  });

  it("refuse toute version ou empreinte autre que la charte en vigueur, sans rien écrire", async () => {
    const h = harness();
    for (const other of [
      { name: "A", version: "1.1", textSha256: SHA },
      { name: "A", version: "1.0", textSha256: "d".repeat(64) },
      { name: "A", version: "0", textSha256: "e".repeat(64) },
    ]) {
      await expect(h.call("praxia:charter-accept", other)).rejects.toThrow();
    }
    expect(h.deps.writeFile).not.toHaveBeenCalled();
  });

  it("clôture refusée si l'acceptation enregistrée n'est pas celle de la charte en vigueur", async () => {
    const onFinalized = vi.fn();
    const h = harness({ name: "A", acceptedAt: "2026-01-01T00:00:00.000Z", version: "0.9", textSha256: "f".repeat(64) }, { onFinalized });
    expect(await h.call("praxia:charter-finalize")).toEqual({ finalized: false });
    expect(h.deps.writeFile).not.toHaveBeenCalled();
    expect(onFinalized).not.toHaveBeenCalled();
  });

  it("refuse une entrée invalide (nom vide, sha mal formé, version absente) sans rien écrire", async () => {
    const h = harness();
    for (const bad of [null, "x", { name: " ", version: "1.0", textSha256: SHA }, { name: "A", version: "1.0", textSha256: "zz" }, { name: "A", textSha256: SHA }, { name: "A".repeat(201), version: "1.0", textSha256: SHA }]) {
      await expect(Promise.resolve(h.call("praxia:charter-accept", bad))).rejects.toThrow();
    }
    expect(h.deps.writeFile).not.toHaveBeenCalled();
  });

  it("fichier illisible ou corrompu : aucune acceptation (l'étape charte revient)", async () => {
    const h = harness();
    const current = { version: "1.0", textSha256: SHA };
    vi.mocked(h.deps.readFile).mockResolvedValueOnce("{pas du json");
    expect(await h.call("praxia:charter-status", current)).toBeNull();
    vi.mocked(h.deps.readFile).mockResolvedValueOnce(JSON.stringify({ name: "A" }));
    expect(await h.call("praxia:charter-status", current)).toBeNull();
  });
});

describe("charte : copie PDF", () => {
  const acceptance: StoredCharterAcceptance = { name: "Jeanne <Dupont>", acceptedAt: NOW.toISOString(), version: "1.0", textSha256: SHA };

  it("HTML statique : la feuille avec le cartouche rempli (nom, date et heure, version), empreinte en pied de page", () => {
    const { html, footerTemplate } = charterCopyDocument(SECTIONS, acceptance);
    expect(html).toContain("Texte &lt;b&gt;un&lt;/b&gt; &amp; suite.");
    expect(html).toContain('class="cartouche"');
    expect(html).toContain("Lu et approuvé");
    expect(html).toContain("Jeanne &lt;Dupont&gt;");
    expect(html).toMatch(/25\/11\/2026 à \d{2} h \d{2}/);
    expect(html).toContain("Version 1.0");
    expect(html).toMatch(/acceptation horodatée/i);
    expect(html.toLowerCase()).not.toContain("<script");
    expect(html.toLowerCase()).not.toContain("qualifiée");
    expect(html.toLowerCase()).not.toContain("signature électronique");
    expect(footerTemplate).toContain(SHA);
    expect(footerTemplate).toMatch(/font-size:\s*[67]pt/);
    expect(footerTemplate.toLowerCase()).not.toContain("<script");
  });

  it("enregistre la copie seulement si le texte transmis est celui qui a été accepté", async () => {
    const h = harness(acceptance);
    expect(await h.call("praxia:save-charter-copy", { sections: SECTIONS })).toEqual({ saved: true, path: "/tmp/charte.pdf" });
    expect(vi.mocked(h.deps.savePdf).mock.calls[0]?.[0].html).toContain("Lu et approuvé");
    expect(vi.mocked(h.deps.savePdf).mock.calls[0]?.[0].footerTemplate).toContain(SHA);
    const changed = [{ ...SECTIONS[0]!, body: "Autre texte." }, SECTIONS[1]!];
    expect(await h.call("praxia:save-charter-copy", { sections: changed })).toEqual({ saved: false, reason: "not_accepted" });
    expect(h.deps.savePdf).toHaveBeenCalledTimes(1);
  });

  it("sans acceptation : rien n'est produit", async () => {
    const h = harness();
    expect(await h.call("praxia:save-charter-copy", { sections: SECTIONS })).toEqual({ saved: false, reason: "not_accepted" });
    expect(h.deps.savePdf).not.toHaveBeenCalled();
  });
});

describe("charte : fichier d'acceptation (userData)", () => {
  it("écrit charter-acceptance.json en mode 600, même par-dessus un fichier plus ouvert", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-charte-"));
    try {
      const file = path.join(dir, CHARTER_ACCEPTANCE_FILE);
      writeFileSync(file, "ancien");
      chmodSync(file, 0o644);
      const store = createCharterFileStore(dir);
      await store.writeFile('{"a":1}');
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(await store.readFile()).toBe('{"a":1}');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fichier absent : lecture nulle", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-charte-"));
    try {
      expect(await createCharterFileStore(dir).readFile()).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("charte : expéditeur IPC", () => {
  function guarded() {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const fakeIpcMain = { handle: (ch: string, fn: never) => void handlers.set(ch, fn), on: vi.fn() } as unknown as IpcMain;
    const writeFile = vi.fn(async () => {});
    const removeFile = vi.fn(async () => {});
    registerCharterIpc(createSecureIpc(fakeIpcMain, false, APP_INDEX_URL), {
      readFile: async () => null,
      writeFile,
      removeFile,
      now: () => NOW,
      current: () => ({ version: "1.0", textSha256: SHA }),
      savePdf: vi.fn(async () => ({ saved: true })),
    });
    const call = (url: string | null, ch: string, ...args: unknown[]) =>
      Promise.resolve().then(() => handlers.get(ch)!({ senderFrame: url === null ? null : { url } }, ...args));
    return { call, writeFile, removeFile };
  }

  it("refuse un expéditeur inconnu (autre origine, frame absente) sans rien écrire", async () => {
    const g = guarded();
    const input = { name: "Jeanne Dupont", version: "1.0", textSha256: SHA };
    await expect(g.call("https://evil.example/", "praxia:charter-accept", input)).rejects.toThrow(/Untrusted/);
    await expect(g.call(null, "praxia:charter-accept", input)).rejects.toThrow(/Untrusted/);
    await expect(g.call("https://evil.example/", "praxia:save-charter-copy", { sections: SECTIONS })).rejects.toThrow(/Untrusted/);
    await expect(g.call("https://evil.example/", "praxia:charter-revoke")).rejects.toThrow(/Untrusted/);
    await expect(g.call(null, "praxia:charter-finalize")).rejects.toThrow(/Untrusted/);
    expect(g.removeFile).not.toHaveBeenCalled();
    expect(g.writeFile).not.toHaveBeenCalled();
    await expect(g.call(APP_INDEX_URL, "praxia:charter-accept", input)).resolves.toMatchObject({ name: "Jeanne Dupont" });
    expect(g.writeFile).toHaveBeenCalledTimes(1);
  });
});

describe("charte : révocation (« Annuler ») tant que l'accueil n'est pas terminé", () => {
  const input = { name: "Jeanne Dupont", version: "1.0", textSha256: SHA };
  const current = { version: "1.0", textSha256: SHA };

  it("annuler supprime le fichier : après relance, la charte est de nouveau à approuver", async () => {
    const h = harness();
    await h.call("praxia:charter-accept", input);
    expect(await h.call("praxia:charter-revoke")).toEqual({ revoked: true });
    expect(h.deps.removeFile).toHaveBeenCalledTimes(1);
    const after = relaunch(h.stored());
    expect(await after.call("praxia:charter-status", current)).toBeNull();
  });

  it("accueil terminé : plus aucune révocation depuis l'app, l'acceptation reste après relance", async () => {
    const h = harness();
    await h.call("praxia:charter-accept", input);
    expect(await h.call("praxia:charter-finalize")).toEqual({ finalized: true });
    expect(await h.call("praxia:charter-revoke")).toEqual({ revoked: false, reason: "onboarding_done" });
    expect(h.deps.removeFile).not.toHaveBeenCalled();
    const after = relaunch(h.stored());
    expect(await after.call("praxia:charter-status", current)).toMatchObject({ name: "Jeanne Dupont", version: "1.0" });
    expect(await after.call("praxia:charter-revoke")).toEqual({ revoked: false, reason: "onboarding_done" });
  });

  it("accueil terminé : une nouvelle acceptation du MÊME texte ne réécrit rien (finalizedAt conservé, nom et date d'origine)", async () => {
    const h = harness();
    await h.call("praxia:charter-accept", { name: "Jeanne Dupont", version: "1.0", textSha256: SHA });
    await h.call("praxia:charter-finalize");
    const before = h.stored();
    (h.deps.writeFile as ReturnType<typeof vi.fn>).mockClear();
    const again = await h.call("praxia:charter-accept", { name: "Quelqu'un d'autre", version: "1.0", textSha256: SHA });
    expect(h.deps.writeFile).not.toHaveBeenCalled();
    expect(h.stored()).toBe(before);
    expect(JSON.parse(h.stored()!)).toMatchObject({ name: "Jeanne Dupont", finalizedAt: "2026-11-25T09:30:00.000Z" });
    // Le renderer reçoit l'acceptation en vigueur, pas celle qu'il proposait.
    expect(again).toEqual(JSON.parse(before!));
    // Après relance : toujours finalisée, toujours non révocable.
    const r = relaunch(h.stored());
    expect(await r.call("praxia:charter-revoke")).toEqual({ revoked: false, reason: "onboarding_done" });
  });

  it("accueil terminé puis texte de la charte changé : la nouvelle acceptation est enregistrée, à finaliser de nouveau", async () => {
    const h = harness();
    await h.call("praxia:charter-accept", { name: "Jeanne Dupont", version: "1.0", textSha256: SHA });
    await h.call("praxia:charter-finalize");
    const otherSha = "b".repeat(64);
    h.setCurrent({ version: "1.1", textSha256: otherSha });
    const next = await h.call("praxia:charter-accept", { name: "Jeanne Dupont", version: "1.1", textSha256: otherSha });
    expect(next).toEqual({ name: "Jeanne Dupont", acceptedAt: "2026-11-25T09:30:00.000Z", version: "1.1", textSha256: otherSha });
    expect(JSON.parse(h.stored()!)).not.toHaveProperty("finalizedAt");
  });

  it("clôture : onFinalized est appelé à chaque finalisation réussie, jamais sans acceptation", async () => {
    const onFinalized = vi.fn();
    const empty = harness(null, { onFinalized });
    expect(await empty.call("praxia:charter-finalize")).toEqual({ finalized: false });
    expect(onFinalized).not.toHaveBeenCalled();
    const h = harness(null, { onFinalized });
    await h.call("praxia:charter-accept", { name: "Jeanne Dupont", version: "1.0", textSha256: SHA });
    expect(onFinalized).not.toHaveBeenCalled();
    expect(await h.call("praxia:charter-finalize")).toEqual({ finalized: true });
    expect(onFinalized).toHaveBeenCalledTimes(1);
  });

  it("clôture : si l'écriture échoue, la finalisation échoue et onFinalized n'est pas appelé", async () => {
    const onFinalized = vi.fn();
    const h = harness(null, { onFinalized });
    await h.call("praxia:charter-accept", { name: "Jeanne Dupont", version: "1.0", textSha256: SHA });
    (h.deps.writeFile as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("disque plein"));
    await expect(h.call("praxia:charter-finalize")).rejects.toThrow();
    expect(onFinalized).not.toHaveBeenCalled();
  });

  it("rien d'enregistré : ni révocation ni clôture", async () => {
    const h = harness();
    expect(await h.call("praxia:charter-revoke")).toEqual({ revoked: false, reason: "none" });
    expect(await h.call("praxia:charter-finalize")).toEqual({ finalized: false });
    expect(h.deps.removeFile).not.toHaveBeenCalled();
    expect(h.deps.writeFile).not.toHaveBeenCalled();
  });

  it("fichier réel : removeFile le supprime, et ne lève pas s'il manque", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-charte-"));
    try {
      const store = createCharterFileStore(dir);
      await store.writeFile("{}");
      await store.removeFile();
      expect(existsSync(path.join(dir, CHARTER_ACCEPTANCE_FILE))).toBe(false);
      await expect(store.removeFile()).resolves.toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("charte : écriture de la copie PDF (mode 600, sans suivre de lien)", () => {
  it("nouveau fichier et fichier existant en 644 : toujours 600 après écriture", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-copie-"));
    try {
      const neuf = path.join(dir, "neuf.pdf");
      await writePrivateFileNoFollow(neuf, Buffer.from("%PDF-1"));
      expect(statSync(neuf).mode & 0o777).toBe(0o600);
      const ancien = path.join(dir, "ancien.pdf");
      writeFileSync(ancien, "ancien contenu plus long");
      chmodSync(ancien, 0o644);
      await writePrivateFileNoFollow(ancien, Buffer.from("%PDF-2"));
      expect(statSync(ancien).mode & 0o777).toBe(0o600);
      expect(readFileSync(ancien, "utf8")).toBe("%PDF-2");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuse d'écrire à travers un lien symbolique : la cible reste intacte", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-copie-"));
    try {
      const cible = path.join(dir, "cible.txt");
      writeFileSync(cible, "intact");
      chmodSync(cible, 0o644);
      const lien = path.join(dir, "copie.pdf");
      symlinkSync(cible, lien);
      await expect(writePrivateFileNoFollow(lien, Buffer.from("%PDF"))).rejects.toThrow();
      expect(readFileSync(cible, "utf8")).toBe("intact");
      expect(statSync(cible).mode & 0o777).toBe(0o644);
      expect(lstatSync(lien).isSymbolicLink()).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
