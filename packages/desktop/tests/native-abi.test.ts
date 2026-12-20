import { describe, expect, it } from "vitest";

import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { interpretProbe, nativeModulePath, refreshInode } from "../scripts/native-abi.mjs";

describe("interpretProbe", () => {
  it("OK quand exit 0 + marqueur ABI", () => {
    expect(interpretProbe("NATIVE_ABI_OK 127\n", 0)).toEqual({ ok: true, abi: "127", error: null });
  });
  it("échec sur exit non-zéro (ABI mismatch typique)", () => {
    const r = interpretProbe("NATIVE_ABI_FAIL compiled against a different Node.js version\n", 1);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("different Node.js version");
  });
  it("échec si pas de marqueur OK même à exit 0 (crash silencieux)", () => {
    expect(interpretProbe("", 0)).toEqual({ ok: false, abi: null, error: "probe exited 0 sans marqueur" });
  });
});

describe("interpretProbe — sonde tuée", () => {
  it("statut null : signale un kill (signature invalide après réécriture sur place)", () => {
    const r = interpretProbe("", null);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("tuée par un signal");
  });
});

describe("refreshInode", () => {
  it("recopie le fichier dans un nouvel inode, contenu identique", () => {
    const dir = mkdtempSync(join(tmpdir(), "native-inode-"));
    const f = join(dir, "x.node");
    writeFileSync(f, Buffer.from([1, 2, 3, 4]));
    const before = statSync(f).ino;
    refreshInode(f);
    expect(statSync(f).ino).not.toBe(before);
    expect([...readFileSync(f)]).toEqual([1, 2, 3, 4]);
  });
});

describe("nativeModulePath", () => {
  // better-sqlite3-multiple-ciphers 13 publie un champ `exports` : `require.resolve` d'un
  // sous-chemin non exporté (build/Release/…) lève ERR_PACKAGE_PATH_NOT_EXPORTED.
  // Son chargeur (lib/binding.js) prend build/Release s'il a été compilé, sinon
  // prebuilds/<plateforme>-<arch>.node (binding.gyp ne compile pas quand ce binaire existe).
  const prebuild = `${process.platform}-${process.arch}.node`;
  function fakeModule(withRelease: boolean): string {
    const root = mkdtempSync(join(tmpdir(), "b3mc-"));
    mkdirSync(join(root, "prebuilds"));
    writeFileSync(join(root, "prebuilds", prebuild), "");
    if (withRelease) {
      mkdirSync(join(root, "build", "Release"), { recursive: true });
      writeFileSync(join(root, "build", "Release", "better_sqlite3.node"), "");
    }
    return root;
  }
  it("prend le binaire précompilé de la plateforme quand rien n'a été compilé", () => {
    const root = fakeModule(false);
    expect(nativeModulePath(root)).toBe(join(root, "prebuilds", prebuild));
  });
  it("prend build/Release quand il existe, comme le chargeur du paquet", () => {
    const root = fakeModule(true);
    expect(nativeModulePath(root)).toBe(join(root, "build", "Release", "better_sqlite3.node"));
  });
  it("résout le paquet installé sans passer par un sous-chemin non exporté", () => {
    expect(nativeModulePath()).toMatch(/better-sqlite3-multiple-ciphers[\\/](build[\\/]Release[\\/]better_sqlite3|prebuilds[\\/][a-z0-9]+-[a-z0-9]+)\.node$/);
  });
});

describe("empaquetage macOS", () => {
  // Le paquet 13 embarque les binaires de toutes les plateformes : l'app macOS n'emporte pas
  // ceux de Linux et Windows (taille, et pas de binaire étranger à signer).
  it("exclut les binaires better-sqlite3 des autres plateformes", () => {
    const yml = readFileSync(resolve(__dirname, "../electron-builder.yml"), "utf8");
    expect(yml).toContain('"!**/node_modules/better-sqlite3-multiple-ciphers/prebuilds/{linux,linuxmusl,win32}-*.node"');
  });
});
