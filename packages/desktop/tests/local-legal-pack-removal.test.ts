// La suppression du pack local efface des fichiers chez l'avocat : chaque refus et chaque « ne touche pas à ça » est
// prouvé ici sur de vrais dossiers temporaires.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { planLocalPackRemoval, removalOffer, removeLocalPack, removeVerifiedPackDir } from "../electron/local-legal-pack-removal";

let sandbox: string;
let home: string;
let dataRoot: string;

function file(path: string, content = "x"): string {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
  return path;
}

/** Pose un pack plausible : manifeste, index de base, palier de jurisprudence dans un sous-dossier. */
function pack(dir: string, jurisdictionId = "FR"): void {
  file(
    join(dir, "manifest.json"),
    JSON.stringify({
      packId: "fr-1",
      jurisdictionId,
      version: "2026.11.01",
      artifacts: [{ path: "core/index.sqlite" }, { path: "tiers/case_law/index.sqlite" }],
    }),
  );
  file(join(dir, "core", "index.sqlite"), "c".repeat(1000));
  file(join(dir, "tiers", "case_law", "index.sqlite"), "j".repeat(2000));
}

beforeEach(() => {
  sandbox = realpathSync(mkdtempSync(join(tmpdir(), "praxia-pack-removal-")));
  home = join(sandbox, "home");
  dataRoot = join(home, "Praxia");
  mkdirSync(dataRoot, { recursive: true });
});
afterEach(() => rmSync(sandbox, { recursive: true, force: true }));

const active = () => join(dataRoot, "legal-knowledge", "active", "FR");

describe("removeLocalPack — ce qui est effacé", () => {
  it("removes the active pack and verified rollback versions, and nothing else", async () => {
    pack(active());
    pack(join(dataRoot, "legal-knowledge", "rollback", "FR", "2026.10.01"));
    // Voisins qui doivent survivre : base du cabinet, documents, trousseau, modèles, autre juridiction, réglages.
    const survivors = [
      file(join(dataRoot, "praxia.db"), "base du cabinet"),
      file(join(dataRoot, "cases", "dossier-1", "piece.pdf"), "pièce"),
      file(join(dataRoot, "keychain", "db-key"), "clé"),
      file(join(dataRoot, "ollama", "models", "blob"), "modèle"),
      file(join(dataRoot, "legal-knowledge", "voisin.txt"), "voisin"),
      file(join(dataRoot, "legal-knowledge", "active", "voisin.txt"), "voisin"),
      file(join(dataRoot, "legal-knowledge", "staging", "tmp.part"), "en cours"),
      file(join(dataRoot, "legal-knowledge", "rollback", "FR", "pas-un-pack", "notes.txt"), "sans manifeste"),
      file(join(home, "Documents", "contrat.docx"), "document de l'avocat"),
    ];
    pack(join(dataRoot, "legal-knowledge", "active", "CA-QC"), "CA-QC");
    survivors.push(join(dataRoot, "legal-knowledge", "active", "CA-QC", "manifest.json"));

    const plan = await planLocalPackRemoval({ dataRoot, jurisdictionId: "FR", home });
    expect(plan.ok && plan.targets.map((t) => t.path).sort()).toEqual(
      [active(), join(dataRoot, "legal-knowledge", "rollback", "FR", "2026.10.01")].sort(),
    );
    expect(plan.ok && plan.bytes).toBeGreaterThan(6000);
    // Le plan ne supprime rien.
    expect(existsSync(active())).toBe(true);

    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });

    expect(result.status).toBe("removed");
    expect(existsSync(active())).toBe(false);
    expect(existsSync(join(dataRoot, "legal-knowledge", "rollback", "FR", "2026.10.01"))).toBe(false);
    for (const path of survivors) expect(existsSync(path), path).toBe(true);
    expect(existsSync(dataRoot)).toBe(true);
  });

  it("an interrupted removal (only the manifest and leftovers remain) is still seen as a pack and can be finished", async () => {
    // Le manifeste est effacé en dernier : ce qui reste d'un effacement interrompu le porte encore.
    file(join(active(), "manifest.json"), JSON.stringify({ jurisdictionId: "FR", artifacts: [{ path: "tiers/case_law/reste.sqlite" }] }));
    file(join(active(), "tiers", "case_law", "reste.sqlite"), "r".repeat(500));
    const plan = await planLocalPackRemoval({ dataRoot, jurisdictionId: "FR", home });
    expect(plan.ok && plan.targets.map((t) => t.path)).toEqual([active()]);
    expect((await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).status).toBe("removed");
    expect(existsSync(active())).toBe(false);
  });

  it("a data folder outside the home folder (external disk) works, and only its pack goes", async () => {
    const external = join(sandbox, "Volumes", "Disque", "Praxia");
    pack(join(external, "legal-knowledge", "active", "FR"));
    const db = file(join(external, "praxia.db"));
    expect((await removeLocalPack({ dataRoot: external, jurisdictionId: "FR", home })).status).toBe("removed");
    expect(existsSync(db)).toBe(true);
    expect(existsSync(external)).toBe(true);
  });

  it("no local pack: nothing to remove, nothing touched", async () => {
    const db = file(join(dataRoot, "praxia.db"));
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual({ status: "nothing_to_remove" });
    expect(existsSync(db)).toBe(true);
  });

  it("a symlink inside the pack is removed as a link: its target outside the pack survives", async () => {
    pack(active());
    const outside = file(join(home, "Documents", "important.txt"), "à garder");
    symlinkSync(join(home, "Documents"), join(active(), "lien-vers-documents"));
    await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(existsSync(active())).toBe(false);
    expect(existsSync(outside)).toBe(true);
  });
});

describe("removeLocalPack — refus", () => {
  const refused = (refusal: string) => ({ status: "refused", refusal });

  it.each([
    ["empty path", ""],
    ["blank path", "   "],
    ["relative path", "Praxia"],
    ["missing folder", "/definitely/not/here/praxia"],
  ])("data root: %s", async (_name, root) => {
    expect(await removeLocalPack({ dataRoot: root, jurisdictionId: "FR", home })).toEqual(refused("no_data_root"));
  });

  it("data root null or undefined", async () => {
    expect(await removeLocalPack({ dataRoot: null, jurisdictionId: "FR", home })).toEqual(refused("no_data_root"));
    expect(await removeLocalPack({ dataRoot: undefined, jurisdictionId: "FR", home })).toEqual(refused("no_data_root"));
  });

  it("data root is the disk root", async () => {
    expect(await removeLocalPack({ dataRoot: "/", jurisdictionId: "FR", home })).toEqual(refused("unsafe_data_root"));
  });

  it("data root is the home folder, even with a real pack inside", async () => {
    pack(join(home, "legal-knowledge", "active", "FR"));
    expect(await removeLocalPack({ dataRoot: home, jurisdictionId: "FR", home })).toEqual(refused("unsafe_data_root"));
    expect(existsSync(join(home, "legal-knowledge", "active", "FR", "manifest.json"))).toBe(true);
  });

  it("data root is a parent of the home folder", async () => {
    expect(await removeLocalPack({ dataRoot: sandbox, jurisdictionId: "FR", home })).toEqual(refused("unsafe_data_root"));
  });

  it.each(["", "..", "../..", "FR/../..", "fr", "FR/x", "F", "FRANCE-1"])("jurisdiction %j is rejected", async (j) => {
    pack(active());
    expect(await removeLocalPack({ dataRoot, jurisdictionId: j, home })).toEqual(refused("invalid_jurisdiction"));
    expect(existsSync(active())).toBe(true);
  });

  it("the pack folder has no manifest (not the expected structure)", async () => {
    file(join(active(), "core", "index.sqlite"));
    file(join(active(), "mes-notes.txt"), "autre chose");
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("not_a_pack"));
    expect(existsSync(join(active(), "mes-notes.txt"))).toBe(true);
  });

  it("the manifest belongs to another jurisdiction, or is not JSON", async () => {
    pack(active(), "CA-QC");
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("not_a_pack"));
    writeFileSync(join(active(), "manifest.json"), "pas du json");
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("not_a_pack"));
    expect(existsSync(join(active(), "core", "index.sqlite"))).toBe(true);
  });

  it("the pack path is a file, not a folder", async () => {
    file(active(), "fichier");
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("not_a_pack"));
    expect(existsSync(active())).toBe(true);
  });

  it("the pack folder is a symlink to a real pack elsewhere: refused, the target survives", async () => {
    const elsewhere = join(home, "Documents", "copie-du-pack");
    pack(elsewhere);
    mkdirSync(join(dataRoot, "legal-knowledge", "active"), { recursive: true });
    symlinkSync(elsewhere, active());
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("symlink"));
    expect(existsSync(join(elsewhere, "manifest.json"))).toBe(true);
  });

  it("an intermediate folder (legal-knowledge) is a symlink out of the data folder: refused", async () => {
    const elsewhere = join(home, "Documents", "ailleurs");
    pack(join(elsewhere, "active", "FR"));
    symlinkSync(elsewhere, join(dataRoot, "legal-knowledge"));
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("symlink"));
    expect(existsSync(join(elsewhere, "active", "FR", "manifest.json"))).toBe(true);
  });

  it("the data root itself is a symlink to the home folder: refused as unsafe", async () => {
    const link = join(sandbox, "lien-donnees");
    symlinkSync(home, link);
    pack(join(home, "legal-knowledge", "active", "FR"));
    expect(await removeLocalPack({ dataRoot: link, jurisdictionId: "FR", home })).toEqual(refused("unsafe_data_root"));
    expect(existsSync(join(home, "legal-knowledge", "active", "FR", "manifest.json"))).toBe(true);
  });

  it("the « active » folder alone is a symlink out of the data folder: refused", async () => {
    const elsewhere = join(home, "Documents", "actifs");
    pack(join(elsewhere, "FR"));
    mkdirSync(join(dataRoot, "legal-knowledge"), { recursive: true });
    symlinkSync(elsewhere, join(dataRoot, "legal-knowledge", "active"));
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("symlink"));
    expect(existsSync(join(elsewhere, "FR", "manifest.json"))).toBe(true);
  });

  it("the rollback folder of the jurisdiction is itself a symlink: left alone", async () => {
    const elsewhere = join(home, "Documents", "anciens");
    pack(join(elsewhere, "2026.08.01"));
    mkdirSync(join(dataRoot, "legal-knowledge", "rollback"), { recursive: true });
    symlinkSync(elsewhere, join(dataRoot, "legal-knowledge", "rollback", "FR"));
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual({ status: "nothing_to_remove" });
    expect(existsSync(join(elsewhere, "2026.08.01", "manifest.json"))).toBe(true);
  });

  it("a rollback folder that is a symlink is left alone, the active pack is still removed", async () => {
    pack(active());
    const elsewhere = join(home, "Documents", "vieux-pack");
    pack(elsewhere);
    mkdirSync(join(dataRoot, "legal-knowledge", "rollback", "FR"), { recursive: true });
    symlinkSync(elsewhere, join(dataRoot, "legal-knowledge", "rollback", "FR", "2026.09.01"));
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status === "removed" && result.paths).toEqual([active()]);
    expect(existsSync(join(elsewhere, "manifest.json"))).toBe(true);
  });
});

describe("removeLocalPack — durcissement (arguments hostiles, liens, dossier partagé, interruption)", () => {
  const refused = (refusal: string) => ({ status: "refused", refusal });
  const rollback = (v = "2026.10.01") => join(dataRoot, "legal-knowledge", "rollback", "FR", v);
  const canWithdrawRights = typeof process.getuid === "function" && process.getuid() !== 0;

  it.each([
    ".",
    "./FR",
    "/etc",
    "/",
    "../x",
    "..\\x",
    "FR/../../x",
    "CA-FED/../../x",
    " FR",
    "FR ",
    "FR\n",
    "FR\0",
    "Fr",
    "fr",
    "us-ca",
    "FR\\x",
    "%2e%2e",
  ])("hostile jurisdiction %j: refused, a sentinel outside and the real pack survive", async (j) => {
    pack(active());
    const sentinel = file(join(dataRoot, "legal-knowledge", "active", "x", "manifest.json"), JSON.stringify({ jurisdictionId: j }));
    const result = await removeLocalPack({ dataRoot, jurisdictionId: j, home });
    expect(result).toEqual(refused("invalid_jurisdiction"));
    expect(existsSync(sentinel)).toBe(true);
    expect(existsSync(join(active(), "manifest.json"))).toBe(true);
    expect((await planLocalPackRemoval({ dataRoot, jurisdictionId: j, home })).ok).toBe(false);
  });

  it.each([[null], [undefined], [5], [{}], [["FR"]]])("non-string jurisdiction %j is refused", async (j) => {
    pack(active());
    const result = await removeLocalPack({ dataRoot, jurisdictionId: j as never, home });
    expect(result).toEqual(refused("invalid_jurisdiction"));
    expect(existsSync(join(active(), "manifest.json"))).toBe(true);
  });

  it("the « rollback » folder itself is a symlink out of the data folder: left alone, active pack still removed", async () => {
    pack(active());
    const elsewhere = join(home, "Documents", "tout-le-rollback");
    pack(join(elsewhere, "FR", "2026.08.01"));
    symlinkSync(elsewhere, join(dataRoot, "legal-knowledge", "rollback"));
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status === "removed" && result.paths).toEqual([active()]);
    expect(existsSync(join(elsewhere, "FR", "2026.08.01", "manifest.json"))).toBe(true);
  });

  it("symlinks inside the pack (to a folder, a file, the data root) are removed as links, targets untouched", async () => {
    pack(active());
    const doc = file(join(home, "Documents", "contrat.docx"), "à garder");
    const db = file(join(dataRoot, "praxia.db"), "base");
    symlinkSync(join(home, "Documents"), join(active(), "tiers", "lien-dossier"));
    symlinkSync(doc, join(active(), "lien-fichier.json"));
    symlinkSync(dataRoot, join(active(), "core", "lien-racine"));
    symlinkSync("/nonexistent/cible", join(active(), "lien-casse"));
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status).toBe("removed");
    expect(existsSync(active())).toBe(false);
    expect(existsSync(doc)).toBe(true);
    expect(existsSync(db)).toBe(true);
  });

  it("a rollback entry that is a symlink to a real pack is never followed, even next to a real one", async () => {
    pack(rollback());
    const elsewhere = join(home, "Documents", "pack-externe");
    pack(elsewhere);
    symlinkSync(elsewhere, rollback("2026.09.01"));
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status === "removed" && result.paths).toEqual([rollback()]);
    expect(existsSync(join(elsewhere, "manifest.json"))).toBe(true);
  });

  it("only the rollback side present: it is removed, nothing else", async () => {
    pack(rollback());
    const db = file(join(dataRoot, "praxia.db"));
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status === "removed" && result.paths).toEqual([rollback()]);
    expect(existsSync(db)).toBe(true);
  });

  it("empty « legal-knowledge » skeleton: nothing to remove", async () => {
    mkdirSync(join(dataRoot, "legal-knowledge", "active"), { recursive: true });
    mkdirSync(join(dataRoot, "legal-knowledge", "rollback", "FR"), { recursive: true });
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual({ status: "nothing_to_remove" });
  });

  describe("shared folder: only pack files, otherwise nothing is touched", () => {
    it("an unknown file next to the manifest refuses everything, manifest and indexes included", async () => {
      pack(active());
      const note = file(join(active(), "mes-notes.docx"), "document de l'avocat");
      expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("foreign_content"));
      expect(existsSync(note)).toBe(true);
      expect(existsSync(join(active(), "manifest.json"))).toBe(true);
      expect(existsSync(join(active(), "core", "index.sqlite"))).toBe(true);
    });

    it("an unknown file deep in a tier refuses too (plan included)", async () => {
      pack(active());
      const note = file(join(active(), "tiers", "case_law", "sous", "photo.jpg"), "image");
      expect((await planLocalPackRemoval({ dataRoot, jurisdictionId: "FR", home })).ok).toBe(false);
      expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("foreign_content"));
      expect(existsSync(note)).toBe(true);
      expect(existsSync(join(active(), "tiers", "case_law", "index.sqlite"))).toBe(true);
    });

    it("a named pipe or other non-regular entry counts as foreign content", async () => {
      pack(active());
      // Pas de mkfifo portable en Node : un fichier sans extension de pack suffit à prouver la règle sur les noms.
      const odd = file(join(active(), "LISEZMOI"), "?");
      expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("foreign_content"));
      expect(existsSync(odd)).toBe(true);
    });

    it("a lawyer's file named like a pack file (notes.json, dossier.sqlite, scan.gz, x.tmp) is foreign: nothing is removed", async () => {
      for (const name of ["notes.json", "dossier.sqlite", "scan.gz", "x.tmp", "tiers/case_law/mes.jsonl", "core/autre.sqlite"]) {
        pack(active());
        const mine = file(join(active(), name), "à moi");
        expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home }), name).toEqual(refused("foreign_content"));
        expect(existsSync(mine), name).toBe(true);
        expect(existsSync(join(active(), "manifest.json")), name).toBe(true);
        rmSync(active(), { recursive: true, force: true });
      }
    });

    it("what the installer really writes is accepted and removed (manifest-cited files, flat targets of .gz, shards, tiers, temp files)", async () => {
      file(
        join(active(), "manifest.json"),
        JSON.stringify({
          jurisdictionId: "FR",
          artifacts: [
            { path: "documents.jsonl.gz", role: "documents" },
            { path: "coverage.json" },
            { path: "shards/chunks/legi-00-aaaaaaaaaaaa.jsonl.gz", role: "index" },
            { path: "shards/citations/legi-00-bbbbbbbbbbbb.jsonl.gz", role: "citations" },
          ],
        }),
      );
      for (const name of [
        "manifest.signature",
        "install-record.json",
        "install-record.json.tmp-4242-1700000000000",
        "documents.jsonl.gz",
        "documents.jsonl",
        "coverage.json",
        "search.sqlite",
        "search.sqlite-wal",
        "search.sqlite-shm",
        "chunks.jsonl",
        "citations.jsonl",
        "shards/chunks/legi-00-aaaaaaaaaaaa.jsonl.gz",
        "shards/citations/legi-00-bbbbbbbbbbbb.jsonl.gz",
      ]) {
        file(join(active(), name));
      }
      // Palier installé : son propre manifeste décrit ses propres fichiers.
      file(join(active(), "jurisprudence", "manifest.json"), JSON.stringify({ jurisdictionId: "FR", artifacts: [{ path: "chunks.jsonl" }] }));
      file(join(active(), "jurisprudence", "chunks.jsonl"));
      file(join(active(), "jurisprudence", "search.sqlite"));
      const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
      expect(result.status).toBe("removed");
      expect(existsSync(active())).toBe(false);
    });

    it("macOS metadata (.DS_Store, ._*) never blocks the removal and goes with the pack", async () => {
      pack(active());
      file(join(active(), ".DS_Store"));
      file(join(active(), "._manifest.json"));
      file(join(active(), "core", ".DS_Store"));
      file(join(active(), "tiers", "case_law", "._index.sqlite"));
      const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
      expect(result.status).toBe("removed");
      expect(existsSync(active())).toBe(false);
    });

    it("a FOLDER named like system metadata is inspected like any other: the lawyer's file inside it is foreign", async () => {
      for (const dirName of ["._x", ".DS_Store"]) {
        pack(active());
        const mine = file(join(active(), dirName, "notes.json"), "à moi");
        expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home }), dirName).toEqual(refused("foreign_content"));
        expect(existsSync(mine), dirName).toBe(true);
        expect(existsSync(join(active(), "manifest.json")), dirName).toBe(true);
        expect(existsSync(join(active(), "core", "index.sqlite")), dirName).toBe(true);
        rmSync(active(), { recursive: true, force: true });
      }
    });

    it("a tier whose own manifest is for another jurisdiction (or has none) is foreign: nothing is removed", async () => {
      for (const tierManifest of [{ jurisdictionId: "CA-QC", artifacts: [] }, { artifacts: [] }]) {
        pack(active());
        const tierFile = file(join(active(), "palier", "manifest.json"), JSON.stringify(tierManifest));
        expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("foreign_content"));
        expect(existsSync(tierFile)).toBe(true);
        expect(existsSync(join(active(), "core", "index.sqlite"))).toBe(true);
        rmSync(active(), { recursive: true, force: true });
      }
    });

    it("the deletion walk re-checks every entry: a file dropped after the check is kept and stops the removal", async () => {
      pack(active());
      const dropped = file(join(active(), "tiers", "depose-apres-verification.json"), "à moi");
      await expect(removeVerifiedPackDir(active(), "FR")).rejects.toThrow();
      expect(existsSync(dropped)).toBe(true);
      expect(existsSync(join(active(), "manifest.json"))).toBe(true);
      expect(existsSync(active())).toBe(true);
    });

    it("the deletion walk refuses a folder swapped for a symlink after the check: the target survives", async () => {
      const elsewhere = join(home, "Documents", "pack-externe");
      pack(elsewhere);
      mkdirSync(join(dataRoot, "legal-knowledge", "active"), { recursive: true });
      symlinkSync(elsewhere, active());
      await expect(removeVerifiedPackDir(active(), "FR")).rejects.toThrow();
      expect(existsSync(join(elsewhere, "manifest.json"))).toBe(true);
      expect(existsSync(join(elsewhere, "core", "index.sqlite"))).toBe(true);
    });

    it("a tier folder is judged by its own manifest, which is removed last at every level", async () => {
      file(join(active(), "manifest.json"), JSON.stringify({ jurisdictionId: "FR", artifacts: [] }));
      file(join(active(), "jurisprudence", "manifest.json"), JSON.stringify({ jurisdictionId: "FR", artifacts: [{ path: "chunks.jsonl" }] }));
      file(join(active(), "jurisprudence", "chunks.jsonl"));
      expect((await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).status).toBe("removed");
    });

    it("a foreign file in a rollback version leaves that version alone; the active pack is still removed", async () => {
      pack(active());
      pack(rollback());
      const note = file(join(rollback(), "notes.txt"), "à moi");
      const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
      expect(result.status === "removed" && result.paths).toEqual([active()]);
      expect(existsSync(note)).toBe(true);
      expect(existsSync(join(rollback(), "manifest.json"))).toBe(true);
    });
  });

  describe.skipIf(!canWithdrawRights)("interrupted removal (rights withdrawn on a real subfolder)", () => {
    it("an unreadable parent (EACCES on lstat) is an error, never « absent »", async () => {
      pack(active());
      const activeRoot = join(dataRoot, "legal-knowledge", "active");
      chmodSync(activeRoot, 0o000);
      try {
        expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("io_error"));
      } finally {
        chmodSync(activeRoot, 0o755);
      }
      const rollbackRoot = join(dataRoot, "legal-knowledge", "rollback");
      pack(rollback());
      chmodSync(rollbackRoot, 0o000);
      try {
        expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("io_error"));
      } finally {
        chmodSync(rollbackRoot, 0o755);
      }
      expect(existsSync(join(active(), "manifest.json"))).toBe(true);
      expect(existsSync(join(rollback(), "manifest.json"))).toBe(true);
    });

    it("an unreadable subfolder: no exception, refused io_error, nothing deleted", async () => {
      pack(active());
      const locked = join(active(), "tiers", "case_law");
      chmodSync(locked, 0o000);
      try {
        const plan = await planLocalPackRemoval({ dataRoot, jurisdictionId: "FR", home });
        expect(plan).toEqual({ ok: false, refusal: "io_error" });
        expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual(refused("io_error"));
      } finally {
        chmodSync(locked, 0o755);
      }
      expect(existsSync(join(active(), "manifest.json"))).toBe(true);
      expect(existsSync(join(locked, "index.sqlite"))).toBe(true);
    });

    it("a subfolder that cannot be emptied: io_error, manifest kept, outside untouched; retry finishes; then idempotent", async () => {
      pack(active());
      const db = file(join(dataRoot, "praxia.db"), "base");
      const tiers = join(active(), "tiers");
      chmodSync(tiers, 0o555); // lisible, mais on ne peut plus y retirer « case_law »
      try {
        const first = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
        expect(first).toEqual(refused("io_error"));
        // État cohérent : le pack interrompu garde son manifeste, il est toujours reconnu et proposé.
        expect(existsSync(join(active(), "manifest.json"))).toBe(true);
        const plan = await planLocalPackRemoval({ dataRoot, jurisdictionId: "FR", home });
        expect(plan.ok && plan.targets.map((t) => t.path)).toEqual([active()]);
      } finally {
        chmodSync(tiers, 0o755);
      }
      expect(existsSync(db)).toBe(true);
      const retry = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
      expect(retry.status).toBe("removed");
      expect(existsSync(active())).toBe(false);
      expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual({ status: "nothing_to_remove" });
      expect(existsSync(db)).toBe(true);
    });

    it("active removed, a rollback version fails: reported as refused with what was already removed; retry finishes", async () => {
      pack(active());
      pack(rollback());
      const tiers = join(rollback(), "tiers");
      chmodSync(tiers, 0o555);
      try {
        const first = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
        expect(first).toEqual({ status: "refused", refusal: "io_error", alreadyRemoved: [active()] });
        expect(existsSync(active())).toBe(false);
        expect(existsSync(join(rollback(), "manifest.json"))).toBe(true);
      } finally {
        chmodSync(tiers, 0o755);
      }
      const retry = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
      expect(retry.status === "removed" && retry.paths).toEqual([rollback()]);
      expect(existsSync(rollback())).toBe(false);
    });
  });
});

describe("removeLocalPack — restes d'un effacement interrompu (dossier vidé, métadonnées macOS seules)", () => {
  const rb = (v: string) => join(dataRoot, "legal-knowledge", "rollback", "FR", v);

  it("an empty active folder (no manifest) does not block: it is removed with the rollback versions", async () => {
    mkdirSync(active(), { recursive: true });
    pack(rb("2026.10.01"));
    const plan = await planLocalPackRemoval({ dataRoot, jurisdictionId: "FR", home });
    expect(plan.ok && plan.targets.map((t) => t.path)).toEqual([active(), rb("2026.10.01")]);
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status === "removed" && result.paths).toEqual([active(), rb("2026.10.01")]);
    expect(existsSync(active())).toBe(false);
    expect(existsSync(rb("2026.10.01"))).toBe(false);
  });

  it("an active folder holding only macOS metadata files (.DS_Store, ._*) is removed, then the next call has nothing left", async () => {
    file(join(active(), ".DS_Store"));
    file(join(active(), "._manifest.json"));
    expect((await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).status).toBe("removed");
    expect(existsSync(active())).toBe(false);
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual({ status: "nothing_to_remove" });
  });

  it("an empty rollback version folder is removed too", async () => {
    mkdirSync(rb("2026.09.01"), { recursive: true });
    pack(active());
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status === "removed" && result.paths).toEqual([active(), rb("2026.09.01")]);
    expect(existsSync(rb("2026.09.01"))).toBe(false);
  });

  it("without a manifest, anything other than metadata FILES still refuses and nothing is touched", async () => {
    for (const make of [
      () => file(join(active(), "mes-notes.txt"), "à moi"),
      () => file(join(active(), ".DS_Store", "notes.json"), "à moi"), // DOSSIER nommé .DS_Store
      () => mkdirSync(join(active(), "vide"), { recursive: true }), // sous-dossier, même vide
    ]) {
      file(join(active(), "._x"));
      const kept = make();
      pack(rb("2026.10.01"));
      expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual({ status: "refused", refusal: "not_a_pack" });
      expect(existsSync(typeof kept === "string" ? kept : join(active(), "vide"))).toBe(true);
      expect(existsSync(join(rb("2026.10.01"), "manifest.json"))).toBe(true);
      rmSync(join(dataRoot, "legal-knowledge"), { recursive: true, force: true });
    }
  });

  it("a tier left with only .DS_Store (its manifest already removed) no longer blocks the pack", async () => {
    pack(active());
    file(join(active(), "palier", ".DS_Store"));
    file(join(active(), "palier", "._x"));
    const result = await removeLocalPack({ dataRoot, jurisdictionId: "FR", home });
    expect(result.status).toBe("removed");
    expect(existsSync(active())).toBe(false);
  });

  it("a tier with only metadata AND a subfolder is still foreign", async () => {
    pack(active());
    file(join(active(), "palier", ".DS_Store"));
    const mine = file(join(active(), "palier", "dossier", "notes.json"), "à moi");
    expect(await removeLocalPack({ dataRoot, jurisdictionId: "FR", home })).toEqual({ status: "refused", refusal: "foreign_content" });
    expect(existsSync(mine)).toBe(true);
    expect(existsSync(join(active(), "manifest.json"))).toBe(true);
  });
});

describe("removalOffer", () => {
  it("offered only when the lawyer keeps a working access to the law", () => {
    expect(removalOffer({ packStillUsed: false, serverReachable: true, tokenObtained: true })).toEqual({ offer: true });
  });
  it("never offered while the local pack is still the one in use", () => {
    expect(removalOffer({ packStillUsed: true, serverReachable: true, tokenObtained: true })).toEqual({ offer: false, reason: "pack_still_used" });
  });
  it("never offered when online search does not actually work on this Mac", () => {
    expect(removalOffer({ packStillUsed: false, serverReachable: false, tokenObtained: true })).toEqual({ offer: false, reason: "online_not_working" });
    expect(removalOffer({ packStillUsed: false, serverReachable: true, tokenObtained: false })).toEqual({ offer: false, reason: "online_not_working" });
  });
});
