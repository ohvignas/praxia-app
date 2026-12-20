// Courses temporelles sur les restes d'un effacement interrompu (dossier ne contenant que des métadonnées macOS) :
// entre la vérification du dossier et son effacement, quelqu'un y pose un fichier, change `.DS_Store` en dossier ou
// remplace un dossier parent par un lien. Système de fichiers réel, avec un point d'injection sur `node:fs/promises`
// pour agir au moment exact où `removeLeftoverDir` relit le dossier. Le moment est compté sur un premier passage
// réussi (rien n'est codé en dur), puis rejoué sur une copie identique.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

type Hook = (op: "lstat" | "readdir", path: string) => void;
const hooks: { current: Hook | null } = { current: null };

vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  return {
    ...actual,
    // Avant l'appel réel : chaque tentative compte, même celle qui échoue (contrôle final « a bien disparu »).
    lstat: async (p: string) => {
      hooks.current?.("lstat", p);
      return actual.lstat(p);
    },
    readdir: async (p: string, ...rest: unknown[]) => {
      hooks.current?.("readdir", p);
      return (actual.readdir as (p: string, ...r: unknown[]) => Promise<unknown>)(p, ...rest);
    },
  };
});

const { removeLocalPack } = await import("../electron/local-legal-pack-removal");

const sandboxes: string[] = [];
afterEach(() => {
  hooks.current = null;
  for (const s of sandboxes.splice(0)) rmSync(s, { recursive: true, force: true });
});

/** Un dossier de pack vidé : seul un `.DS_Store` reste dans `active/FR`. */
function leftover(): { home: string; dataRoot: string; target: string } {
  const sandbox = realpathSync(mkdtempSync(join(tmpdir(), "praxia-pack-race-")));
  sandboxes.push(sandbox);
  const home = join(sandbox, "home");
  const dataRoot = join(home, "Praxia");
  const target = join(dataRoot, "legal-knowledge", "active", "FR");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, ".DS_Store"), "meta");
  return { home, dataRoot, target };
}

/** Nombre d'appels `op` sur `target` lors d'une suppression réussie. */
async function countCalls(op: "lstat" | "readdir"): Promise<number> {
  const f = leftover();
  let n = 0;
  hooks.current = (o, p) => {
    if (o === op && p === f.target) n++;
  };
  expect((await removeLocalPack({ dataRoot: f.dataRoot, jurisdictionId: "FR", home: f.home })).status).toBe("removed");
  hooks.current = null;
  return n;
}

/** Rejoue une suppression et exécute `act` au `nth` appel `op` sur le dossier cible. */
async function raceAt(op: "lstat" | "readdir", nth: number, act: (f: ReturnType<typeof leftover>) => void) {
  const f = leftover();
  let n = 0;
  hooks.current = (o, p) => {
    if (o === op && p === f.target && ++n === nth) act(f);
  };
  const result = await removeLocalPack({ dataRoot: f.dataRoot, jurisdictionId: "FR", home: f.home });
  hooks.current = null;
  return { f, result };
}

describe("removeLeftoverDir — rejugement de chaque entrée juste avant l'effacement", () => {
  it("un fichier étranger posé pendant l'effacement arrête tout : il reste, refus foreign_content", async () => {
    const last = await countCalls("readdir"); // le dernier parcours du dossier est celui de removeLeftoverDir
    const { f, result } = await raceAt("readdir", last, (x) => writeFileSync(join(x.target, "notes.txt"), "à garder"));
    expect(result).toMatchObject({ status: "refused", refusal: "foreign_content" });
    expect(existsSync(join(f.target, "notes.txt"))).toBe(true);
  });

  it("un `.DS_Store` devenu dossier pendant l'effacement arrête tout : son contenu reste, refus foreign_content", async () => {
    const last = await countCalls("readdir");
    const { f, result } = await raceAt("readdir", last, (x) => {
      rmSync(join(x.target, ".DS_Store"));
      mkdirSync(join(x.target, ".DS_Store"));
      writeFileSync(join(x.target, ".DS_Store", "dedans.txt"), "à garder");
    });
    expect(result).toMatchObject({ status: "refused", refusal: "foreign_content" });
    expect(existsSync(join(f.target, ".DS_Store", "dedans.txt"))).toBe(true);
  });
});

describe("removeLeftoverDir — chemin réel revérifié avant de lire le dossier", () => {
  it("un dossier parent remplacé par un lien juste avant la lecture : refus symlink, la cible du lien n'est pas touchée", async () => {
    // Appels lstat sur le dossier : … , celui de removeLeftoverDir, puis le contrôle final « a bien disparu ».
    const lstats = await countCalls("lstat");
    const { f, result } = await raceAt("lstat", lstats - 1, (x) => {
      // `active` devient un lien vers un autre dossier de même forme : lstat(active/FR) voit toujours un vrai
      // dossier, seul le chemin réel trahit l'échange.
      const active = join(x.dataRoot, "legal-knowledge", "active");
      const elsewhere = join(x.home, "Ailleurs");
      mkdirSync(join(elsewhere, "FR"), { recursive: true });
      writeFileSync(join(elsewhere, "FR", ".DS_Store"), "à garder");
      renameSync(active, `${active}.orig`);
      symlinkSync(elsewhere, active);
    });
    expect(result).toMatchObject({ status: "refused", refusal: "symlink" });
    expect(existsSync(join(f.home, "Ailleurs", "FR", ".DS_Store"))).toBe(true);
  });
});
