import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemoryAuthOsProvider, isValidMnemonic } from "@praxia/auth";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  acknowledgeUnavailableRecoveryPhrase,
  afterDatabaseOpened,
  confirmRecoveryPhrase,
  DataRootUnavailableError,
  hasExistingKey,
  forgetUnverifiedRestore,
  isRestoreUnverified,
  markRestoreVerified,
  readPendingRecoveryPhrase,
  recoveryPhraseStatus,
  RESTORE_REQUIRED,
  RestoreRequiredError,
  resolveBootKey,
  restoreFromMnemonic,
  SALT_MISSING,
  SaltMissingError,
  setupNewKey,
  unlockKey,
} from "../../electron/auth/db-key";

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

async function mkDir(): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), "praxia-dbkey-"));
  return dir;
}

describe("db-key setup", () => {
  it("generates a 24-word mnemonic and a 64-hex SQLCipher key, stored privately", async () => {
    const provider = new InMemoryAuthOsProvider();
    const result = await setupNewKey({ dir: await mkDir(), provider });

    expect(isValidMnemonic(result.mnemonic)).toBe(true);
    expect(result.mnemonic.trim().split(/\s+/)).toHaveLength(24);
    expect(result.dbKeyHex).toMatch(/^[a-f0-9]{64}$/);

    expect(await hasExistingKey(dir)).toBe(true);
    if (process.platform !== "win32") {
      expect((await stat(join(dir, "praxia-master.key"))).mode & 0o777).toBe(0o600);
      expect((await stat(join(dir, "praxia.salt"))).mode & 0o777).toBe(0o600);
    }
  });

  it("never writes the SQLCipher key or the raw master key to disk", async () => {
    const provider = new InMemoryAuthOsProvider();
    const result = await setupNewKey({ dir: await mkDir(), provider });

    const masterFile = await readFile(join(dir, "praxia-master.key"));
    expect(masterFile.toString("hex")).not.toContain(result.dbKeyHex);
    expect(masterFile.toString("utf8")).not.toContain(result.dbKeyHex);
  });

  it("reports no existing key on a fresh directory", async () => {
    expect(await hasExistingKey(await mkDir())).toBe(false);
  });

  it("clé déjà présente : refus, la clé existante n'est jamais écrasée", async () => {
    const provider = new InMemoryAuthOsProvider();
    await setupNewKey({ dir: await mkDir(), provider });
    const before = await readFile(join(dir, "praxia-master.key"));
    const saltBefore = await readFile(join(dir, "praxia.salt"));
    await expect(setupNewKey({ dir, provider })).rejects.toThrow(/clé existe déjà/);
    expect(await readFile(join(dir, "praxia-master.key"))).toEqual(before);
    expect(await readFile(join(dir, "praxia.salt"))).toEqual(saltBefore);
  });
});

describe("db-key unlock + restore determinism", () => {
  it("unlock derives the same key as setup", async () => {
    const provider = new InMemoryAuthOsProvider();
    const setup = await setupNewKey({ dir: await mkDir(), provider });

    const unlocked = await unlockKey({ dir, provider });
    expect(unlocked.dbKeyHex).toBe(setup.dbKeyHex);
  });

  it("restoreFromMnemonic rebuilds the same key with a fresh provider", async () => {
    const setup = await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider() });

    const freshProvider = new InMemoryAuthOsProvider();
    const restored = await restoreFromMnemonic({
      dir,
      provider: freshProvider,
      mnemonic: setup.mnemonic,
      dataRoot: null,
    });
    expect(restored.dbKeyHex).toBe(setup.dbKeyHex);

    // After restore, a plain unlock on the same device must also work.
    const unlocked = await unlockKey({ dir, provider: freshProvider });
    expect(unlocked.dbKeyHex).toBe(setup.dbKeyHex);
  });

  it("clé restaurée : non prouvée tant que le serveur n'a pas ouvert la base", async () => {
    const setup = await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider() });
    expect(await isRestoreUnverified(dir)).toBe(false);
    await restoreFromMnemonic({ dir, provider: new InMemoryAuthOsProvider(), mnemonic: setup.mnemonic });
    expect(await isRestoreUnverified(dir)).toBe(true);
    await markRestoreVerified(dir);
    expect(await isRestoreUnverified(dir)).toBe(false);
  });

  it("sel de restauration invalide (≠ 16 octets) : supprimé au marquage, le sel de ce Mac reste intact", async () => {
    await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider() });
    const salt = await readFile(join(dir, "praxia.salt"));
    await writeFile(join(dir, "praxia.salt.restore"), Buffer.alloc(5));
    await writeFile(join(dir, "praxia-restore.unverified"), "");
    await markRestoreVerified(dir);
    expect(await readdir(dir)).not.toContain("praxia.salt.restore");
    expect(await readFile(join(dir, "praxia.salt"))).toEqual(salt);
    expect(await isRestoreUnverified(dir)).toBe(false);
  });

  it("clé restaurée qui n'ouvre pas la base : retirée ; une clé prouvée n'est jamais retirée", async () => {
    const setup = await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider() });
    await forgetUnverifiedRestore(dir);
    expect(await hasExistingKey(dir)).toBe(true);
    await restoreFromMnemonic({ dir, provider: new InMemoryAuthOsProvider(), mnemonic: setup.mnemonic });
    await forgetUnverifiedRestore(dir);
    expect(await hasExistingKey(dir)).toBe(false);
  });

  it("sel écrit à côté de la base (setup) ; s'il y manque, le déverrouillage n'écrit rien, la copie attend la preuve", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    try {
      const provider = new InMemoryAuthOsProvider();
      await setupNewKey({ dir: await mkDir(), provider, dataRoot });
      const salt = await readFile(join(dir, "praxia.salt"));
      expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(salt);
      await rm(join(dataRoot, "praxia.salt"));
      const unlocked = await unlockKey({ dir, provider, dataRoot });
      await expect(stat(join(dataRoot, "praxia.salt"))).rejects.toThrow();
      await afterDatabaseOpened({ dir, dataRoot, usedSalt: unlocked.salt, stillSameDataRoot: () => true, log: () => undefined });
      expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(salt);
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  });

  it("Mac neuf (userData vide) : la phrase seule rouvre la base grâce au sel du dossier de données", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    const freshUserData = await mkdtemp(join(tmpdir(), "praxia-fresh-"));
    try {
      const setup = await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider(), dataRoot });
      const restored = await restoreFromMnemonic({
        dir: freshUserData,
        provider: new InMemoryAuthOsProvider(),
        mnemonic: setup.mnemonic,
        dataRoot,
      });
      expect(restored.dbKeyHex).toBe(setup.dbKeyHex);
      // Le déverrouillage suivant (Touch ID) dérive la même clé, avant même la preuve.
      const provider = new InMemoryAuthOsProvider();
      await restoreFromMnemonic({ dir: freshUserData, provider, mnemonic: setup.mnemonic, dataRoot });
      expect((await unlockKey({ dir: freshUserData, provider, dataRoot })).dbKeyHex).toBe(setup.dbKeyHex);
      await markRestoreVerified(freshUserData);
      expect(await readFile(join(freshUserData, "praxia.salt"))).toEqual(await readFile(join(dataRoot, "praxia.salt")));
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
      await rm(freshUserData, { recursive: true, force: true });
    }
  });

  it("sel périmé dans le dossier de données (base supprimée, accueil interrompu) : setup l'écrase, la phrase rouvre la base", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    const freshUserData = await mkdtemp(join(tmpdir(), "praxia-fresh-"));
    try {
      await writeFile(join(dataRoot, "praxia.salt"), Buffer.alloc(16, 7));
      const setup = await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider(), dataRoot });
      expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(await readFile(join(dir, "praxia.salt")));
      const restored = await restoreFromMnemonic({
        dir: freshUserData,
        provider: new InMemoryAuthOsProvider(),
        mnemonic: setup.mnemonic,
        dataRoot,
      });
      expect(restored.dbKeyHex).toBe(setup.dbKeyHex);
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
      await rm(freshUserData, { recursive: true, force: true });
    }
  });

  it("déverrouillage : un sel différent dans le dossier de données n'est pas touché avant la preuve (base B, clé A)", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    try {
      const provider = new InMemoryAuthOsProvider();
      // Clé A prouvée sur ce Mac ; le dossier choisi contient la base B et son propre sel.
      const keyA = await setupNewKey({ dir: await mkDir(), provider });
      const saltB = Buffer.alloc(16, 7);
      await writeFile(join(dataRoot, "praxia.salt"), saltB);
      expect((await unlockKey({ dir, provider, dataRoot })).dbKeyHex).toBe(keyA.dbKeyHex);
      // La base refuse la clé A : le sel de B doit rester intact (sinon B est perdue).
      expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(saltB);
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  });

  it("déverrouillage : un dossier de données illisible n'empêche pas d'ouvrir (rien n'y est écrit)", async () => {
    const provider = new InMemoryAuthOsProvider();
    const setup = await setupNewKey({ dir: await mkDir(), provider });
    const notADir = join(dir, "pas-un-dossier");
    await writeFile(notADir, "x");
    expect((await unlockKey({ dir, provider, dataRoot: notADir })).dbKeyHex).toBe(setup.dbKeyHex);
  });

  it("déverrouillage sans sel sur ce Mac : celui du dossier de données sert (jamais un ENOENT brut) ; aucun → SaltMissingError", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    try {
      const provider = new InMemoryAuthOsProvider();
      const setup = await setupNewKey({ dir: await mkDir(), provider, dataRoot });
      await rm(join(dir, "praxia.salt"));
      const unlocked = await unlockKey({ dir, provider, dataRoot });
      expect(unlocked.dbKeyHex).toBe(setup.dbKeyHex);
      // Recopié sur ce Mac seulement après la preuve.
      await expect(stat(join(dir, "praxia.salt"))).rejects.toThrow();
      await afterDatabaseOpened({ dir, dataRoot, usedSalt: unlocked.salt, stillSameDataRoot: () => true, log: () => undefined });
      expect(await readFile(join(dir, "praxia.salt"))).toEqual(await readFile(join(dataRoot, "praxia.salt")));
      await rm(join(dir, "praxia.salt"));
      await rm(join(dataRoot, "praxia.salt"));
      await expect(unlockKey({ dir, provider, dataRoot })).rejects.toBeInstanceOf(SaltMissingError);
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  });

  it("sel tronqué (≠ 16 octets) : jamais utilisé ni recopié", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    try {
      const provider = new InMemoryAuthOsProvider();
      const setup = await setupNewKey({ dir: await mkDir(), provider, dataRoot });
      await writeFile(join(dir, "praxia.salt"), Buffer.alloc(8, 1));
      // Le sel tronqué de ce Mac est écarté : celui du dossier de données (valide) sert.
      expect((await unlockKey({ dir, provider, dataRoot })).dbKeyHex).toBe(setup.dbKeyHex);
      await writeFile(join(dataRoot, "praxia.salt"), Buffer.alloc(8, 1));
      await expect(unlockKey({ dir, provider, dataRoot })).rejects.toBeInstanceOf(SaltMissingError);
      // Restauration : sel tronqué partout → refus dédié.
      const fresh = join(dataRoot, "fresh");
      await expect(
        restoreFromMnemonic({ dir: fresh, provider: new InMemoryAuthOsProvider(), mnemonic: setup.mnemonic, dataRoot }),
      ).rejects.toBeInstanceOf(SaltMissingError);
      // Après preuve : un sel utilisé tronqué n'est jamais écrit.
      const good = Buffer.alloc(16, 3);
      await writeFile(join(dataRoot, "praxia.salt"), good);
      await afterDatabaseOpened({ dir, dataRoot, usedSalt: Buffer.alloc(8, 1), stillSameDataRoot: () => true, log: () => undefined });
      expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(good);
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  });

  describe("après l'ouverture de la base (afterDatabaseOpened)", () => {
    it("ordre : la restauration est d'abord marquée prouvée, puis le sel réellement utilisé est copié (pas celui relu sur disque)", async () => {
      const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
      try {
        await mkDir();
        await writeFile(join(dir, "praxia.salt"), Buffer.alloc(16, 1));
        await writeFile(join(dataRoot, "praxia.salt"), Buffer.alloc(16, 2));
        const used = Buffer.alloc(16, 9);
        const calls: string[] = [];
        await afterDatabaseOpened(
          { dir, dataRoot, usedSalt: used, stillSameDataRoot: () => true, log: () => undefined },
          {
            markRestoreVerified: async () => {
              calls.push(`mark:${(await readFile(join(dataRoot, "praxia.salt")))[0]}`);
            },
          },
        );
        expect(calls).toEqual(["mark:2"]);
        expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(used);
        const leftovers = (await readdir(dataRoot)).filter((n) => n !== "praxia.salt");
        expect(leftovers).toEqual([]);
        expect((await stat(join(dataRoot, "praxia.salt"))).mode & 0o777).toBe(0o600);
      } finally {
        await rm(dataRoot, { recursive: true, force: true });
      }
    });

    it("markRestoreVerified échoue ⇒ le sel du dossier de données reste intact", async () => {
      const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
      try {
        await mkDir();
        const before = Buffer.alloc(16, 2);
        await writeFile(join(dataRoot, "praxia.salt"), before);
        const log = vi.fn();
        await afterDatabaseOpened(
          { dir, dataRoot, usedSalt: Buffer.alloc(16, 9), stillSameDataRoot: () => true, log },
          { markRestoreVerified: () => Promise.reject(new Error("EIO")) },
        );
        expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(before);
        expect(log).toHaveBeenCalled();
      } finally {
        await rm(dataRoot, { recursive: true, force: true });
      }
    });

    it("sel de restauration encore présent ⇒ rien n'est copié", async () => {
      const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
      try {
        await mkDir();
        await writeFile(join(dir, "praxia.salt.restore"), Buffer.alloc(16, 5));
        const before = Buffer.alloc(16, 2);
        await writeFile(join(dataRoot, "praxia.salt"), before);
        await afterDatabaseOpened(
          { dir, dataRoot, usedSalt: Buffer.alloc(16, 9), stillSameDataRoot: () => true, log: () => undefined },
          { markRestoreVerified: async () => undefined },
        );
        expect(await readFile(join(dataRoot, "praxia.salt"))).toEqual(before);
      } finally {
        await rm(dataRoot, { recursive: true, force: true });
      }
    });

    it("dossier de données changé entre-temps ⇒ rien n'est copié", async () => {
      const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
      try {
        await mkDir();
        await afterDatabaseOpened({ dir, dataRoot, usedSalt: Buffer.alloc(16, 9), stillSameDataRoot: () => false, log: () => undefined });
        await expect(stat(join(dataRoot, "praxia.salt"))).rejects.toThrow();
      } finally {
        await rm(dataRoot, { recursive: true, force: true });
      }
    });
  });

  it("restauration : le sel de ce Mac n'est pas touché avant la preuve ; clé refusée → il reste intact", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    try {
      // Coffre A sur ce Mac (sel A dans userData) ; la base du dossier de données vient du coffre B (sel B).
      await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider() });
      const saltA = await readFile(join(dir, "praxia.salt"));
      const otherUserData = join(dataRoot, "autre-mac");
      const vaultB = await setupNewKey({ dir: otherUserData, provider: new InMemoryAuthOsProvider(), dataRoot });
      const provider = new InMemoryAuthOsProvider();
      const restored = await restoreFromMnemonic({ dir, provider, mnemonic: vaultB.mnemonic, dataRoot });
      expect(restored.dbKeyHex).toBe(vaultB.dbKeyHex);
      expect(await readFile(join(dir, "praxia.salt"))).toEqual(saltA);
      expect((await unlockKey({ dir, provider, dataRoot })).dbKeyHex).toBe(vaultB.dbKeyHex);
      await forgetUnverifiedRestore(dir);
      expect(await readFile(join(dir, "praxia.salt"))).toEqual(saltA);
      // Seconde tentative, prouvée cette fois : le sel B devient celui de ce Mac.
      await restoreFromMnemonic({ dir, provider, mnemonic: vaultB.mnemonic, dataRoot });
      await markRestoreVerified(dir);
      expect(await readFile(join(dir, "praxia.salt"))).toEqual(await readFile(join(dataRoot, "praxia.salt")));
      expect((await unlockKey({ dir, provider, dataRoot })).dbKeyHex).toBe(vaultB.dbKeyHex);
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  });

  it("sel introuvable : refus dédié, jamais de sel neuf ni de clé écrite", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "praxia-dataroot-"));
    try {
      const setup = await setupNewKey({ dir: await mkDir(), provider: new InMemoryAuthOsProvider() });
      const freshUserData = join(dataRoot, "userdata");
      const err = await restoreFromMnemonic({
        dir: freshUserData,
        provider: new InMemoryAuthOsProvider(),
        mnemonic: setup.mnemonic,
        dataRoot,
      }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SaltMissingError);
      expect((err as SaltMissingError).code).toBe(SALT_MISSING);
      await expect(stat(join(dataRoot, "praxia.salt"))).rejects.toThrow();
      await expect(stat(join(freshUserData, "praxia.salt"))).rejects.toThrow();
      expect(await hasExistingKey(freshUserData)).toBe(false);
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  });

  it("rejects an invalid mnemonic on restore", async () => {
    await expect(
      restoreFromMnemonic({
        dir: await mkDir(),
        provider: new InMemoryAuthOsProvider(),
        mnemonic: "not a valid bip39 phrase at all",
      }),
    ).rejects.toThrow();
  });
});

describe("setupNewKey : sel non écrit à côté de la base", () => {
  it("dossier absent : jamais recréé ; clé, phrase et sel tout juste écrits effacés ; DataRootUnavailableError", async () => {
    const d = await mkDir();
    const absent = join(d, "disque-debranche", "Praxia Data");
    await expect(setupNewKey({ dir: d, provider: new InMemoryAuthOsProvider(), dataRoot: absent })).rejects.toBeInstanceOf(
      DataRootUnavailableError,
    );
    expect(await readdir(d)).toEqual([]);
    expect(await hasExistingKey(d)).toBe(false);
    expect(await recoveryPhraseStatus(d)).toBe("absent");
  });

  it("dossier en lecture seule : même nettoyage", async () => {
    const d = await mkDir();
    const readOnly = await mkdtemp(join(tmpdir(), "praxia-dataroot-ro-"));
    try {
      await chmod(readOnly, 0o500);
      await expect(setupNewKey({ dir: d, provider: new InMemoryAuthOsProvider(), dataRoot: readOnly })).rejects.toBeInstanceOf(
        DataRootUnavailableError,
      );
      expect(await readdir(d)).toEqual([]);
      // Erreur d'origine gardée (un disque plein ne passe pas pour un dossier introuvable) et journalisée.
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      try {
        const err = await setupNewKey({ dir: d, provider: new InMemoryAuthOsProvider(), dataRoot: readOnly }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(DataRootUnavailableError);
        expect((err as Error & { cause?: { code?: string } }).cause?.code).toBe("EACCES");
        expect(warn.mock.calls.some((c) => String(c[0]).includes("EACCES"))).toBe(true);
        // Jamais le chemin (nom de session macOS, dossier client) : le code seul.
        expect(warn.mock.calls.some((c) => String(c.join(" ")).includes(readOnly))).toBe(false);
      } finally {
        warn.mockRestore();
      }
    } finally {
      await chmod(readOnly, 0o700);
      await rm(readOnly, { recursive: true, force: true });
    }
  });
});

describe("resolveBootKey", () => {
  it("sets up on first boot without prompting Touch ID, unlocks with Touch ID afterwards", async () => {
    const provider = new InMemoryAuthOsProvider();
    const promptTouchId = vi.fn<() => Promise<void>>().mockResolvedValue();

    const first = await resolveBootKey({ dir: await mkDir(), provider, promptTouchId, databaseExists: false });
    expect(first.mnemonic).toBeDefined();
    expect(promptTouchId).not.toHaveBeenCalled();

    const second = await resolveBootKey({ dir, provider, promptTouchId, databaseExists: true });
    expect(second.mnemonic).toBeUndefined();
    expect(second.dbKeyHex).toBe(first.dbKeyHex);
    expect(promptTouchId).toHaveBeenCalledOnce();
  });

  it("première installation, dossier de données absent ou en lecture seule : refus AVANT toute écriture de clé", async () => {
    const provider = new InMemoryAuthOsProvider();
    const promptTouchId = vi.fn<() => Promise<void>>().mockResolvedValue();
    const d = await mkDir();
    const absent = join(d, "disque-debranche", "Praxia Data");
    await expect(resolveBootKey({ dir: d, provider, promptTouchId, databaseExists: false, dataRoot: absent })).rejects.toBeInstanceOf(
      DataRootUnavailableError,
    );
    expect(await readdir(d)).toEqual([]);
    const readOnly = await mkdtemp(join(tmpdir(), "praxia-dataroot-ro-"));
    try {
      await chmod(readOnly, 0o500);
      await expect(
        resolveBootKey({ dir: d, provider, promptTouchId, databaseExists: false, dataRoot: readOnly }),
      ).rejects.toBeInstanceOf(DataRootUnavailableError);
      expect(await hasExistingKey(d)).toBe(false);
      expect(await readdir(d)).toEqual([]);
    } finally {
      await chmod(readOnly, 0o700);
      await rm(readOnly, { recursive: true, force: true });
    }
  });

  it("does not unlock if Touch ID is refused", async () => {
    const provider = new InMemoryAuthOsProvider();
    await resolveBootKey({
      dir: await mkDir(),
      provider,
      promptTouchId: vi.fn<() => Promise<void>>().mockResolvedValue(),
      databaseExists: false,
    });

    await expect(
      resolveBootKey({
        dir,
        provider,
        promptTouchId: vi.fn<() => Promise<void>>().mockRejectedValue(new Error("canceled")),
        databaseExists: true,
      }),
    ).rejects.toThrow("canceled");
  });

  it("base présente sans clé : jamais de clé neuve, restauration par la phrase demandée", async () => {
    const provider = new InMemoryAuthOsProvider();
    const promptTouchId = vi.fn<() => Promise<void>>().mockResolvedValue();
    const d = await mkDir();

    const attempt = resolveBootKey({ dir: d, provider, promptTouchId, databaseExists: true });
    await expect(attempt).rejects.toBeInstanceOf(RestoreRequiredError);
    await expect(attempt).rejects.toMatchObject({ code: RESTORE_REQUIRED });

    // Rien d'écrit : ni clé, ni phrase en attente (une phrase neuve n'ouvrirait pas la base existante).
    expect(await hasExistingKey(d)).toBe(false);
    expect(await recoveryPhraseStatus(d)).toBe("absent");
    expect(promptTouchId).not.toHaveBeenCalled();
  });
});

describe("phrase de récupération en attente de confirmation", () => {
  it("setup : la phrase reste lisible (plusieurs fois) jusqu'à confirmation, chiffrée et privée sur disque", async () => {
    const provider = new InMemoryAuthOsProvider();
    const { mnemonic } = await setupNewKey({ dir: await mkDir(), provider });
    expect(await recoveryPhraseStatus(dir)).toBe("pending");
    expect(await readPendingRecoveryPhrase({ dir, provider })).toBe(mnemonic);
    // Lecture répétable : un rechargement de l'écran ou une relance la retrouvent.
    expect(await readPendingRecoveryPhrase({ dir, provider })).toBe(mnemonic);
    const raw = await readFile(join(dir, "praxia-recovery-pending.bin"));
    for (const word of mnemonic.split(" ")) expect(raw.toString("utf8")).not.toContain(word);
    if (process.platform !== "win32") {
      expect((await stat(join(dir, "praxia-recovery-pending.bin"))).mode & 0o777).toBe(0o600);
    }
  });

  it("confirmation : la phrase est effacée du disque et l'état devient « confirmed »", async () => {
    const provider = new InMemoryAuthOsProvider();
    await setupNewKey({ dir: await mkDir(), provider });
    await confirmRecoveryPhrase(dir);
    expect(await readPendingRecoveryPhrase({ dir, provider })).toBeNull();
    expect(await recoveryPhraseStatus(dir)).toBe("confirmed");
    await expect(stat(join(dir, "praxia-recovery-pending.bin"))).rejects.toThrow();
  });

  it("coffre existant sans phrase en attente ni confirmation (profil ancien) : « unavailable » ; aucun coffre : « absent »", async () => {
    const provider = new InMemoryAuthOsProvider();
    expect(await recoveryPhraseStatus(await mkDir())).toBe("absent");
    await setupNewKey({ dir, provider });
    await rm(join(dir, "praxia-recovery-pending.bin"));
    expect(await recoveryPhraseStatus(dir)).toBe("unavailable");
    expect(await readPendingRecoveryPhrase({ dir, provider })).toBeNull();
  });

  it("profil ancien : « indisponible » pris en compte → état distinct, jamais « confirmed »", async () => {
    const provider = new InMemoryAuthOsProvider();
    await setupNewKey({ dir: await mkDir(), provider });
    await rm(join(dir, "praxia-recovery-pending.bin"));
    await acknowledgeUnavailableRecoveryPhrase(dir);
    expect(await recoveryPhraseStatus(dir)).toBe("unavailable-acknowledged");
    await expect(stat(join(dir, "praxia-recovery.confirmed"))).rejects.toThrow();
  });

  it("phrase en attente : la prise en compte « indisponible » est refusée (seule la confirmation l'efface)", async () => {
    const provider = new InMemoryAuthOsProvider();
    const { mnemonic } = await setupNewKey({ dir: await mkDir(), provider });
    await expect(acknowledgeUnavailableRecoveryPhrase(dir)).rejects.toThrow();
    expect(await recoveryPhraseStatus(dir)).toBe("pending");
    expect(await readPendingRecoveryPhrase({ dir, provider })).toBe(mnemonic);
  });

  it("restauration par la phrase : l'état devient « confirmed » et la phrase en attente est effacée", async () => {
    const provider = new InMemoryAuthOsProvider();
    const { mnemonic } = await setupNewKey({ dir: await mkDir(), provider });
    await restoreFromMnemonic({ dir, provider: new InMemoryAuthOsProvider(), mnemonic });
    expect(await recoveryPhraseStatus(dir)).toBe("confirmed");
    await expect(stat(join(dir, "praxia-recovery-pending.bin"))).rejects.toThrow();
  });

  it("confirmation après une prise en compte « indisponible » : « confirmed » l'emporte", async () => {
    const provider = new InMemoryAuthOsProvider();
    await setupNewKey({ dir: await mkDir(), provider });
    await rm(join(dir, "praxia-recovery-pending.bin"));
    await acknowledgeUnavailableRecoveryPhrase(dir);
    await confirmRecoveryPhrase(dir);
    expect(await recoveryPhraseStatus(dir)).toBe("confirmed");
  });
});
