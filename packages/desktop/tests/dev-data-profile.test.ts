import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DEV_DATA_DIR_ENV,
  DEV_PROFILE_BANNER_CSS,
  DEV_USE_REAL_DATA_ENV,
  devProfileRefusal,
  devProfileStorageRefusal,
  devProfileWindowTitle,
  devTrialBannerCss,
  resolveDevDataProfile,
} from "../electron/dev-data-profile";

let root: string;
let realUserData: string;
let copy: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "praxia-dev-profile-")));
  realUserData = path.join(root, "Application Support", "@praxia", "desktop");
  copy = path.join(root, "copie");
  mkdirSync(realUserData, { recursive: true });
  mkdirSync(copy, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const base = () => ({ defaultUserData: realUserData, isPackaged: false, packagedDevProfileAllowed: false });

describe("dossier de données d'essai", () => {
  // Test existant modifié (2e fois) : il figeait le trou de la relecture — un build d'essai marqué, lancé sans
  // variable (Dock, `open -a`), ouvrait la vraie base. Seul le build de production garde son dossier sans variable.
  it("build de production (non marqué) sans variable : vrai dossier, aucun changement", () => {
    for (const env of [{}, { [DEV_DATA_DIR_ENV]: "" }]) {
      expect(resolveDevDataProfile({ ...base(), isPackaged: true, env })).toEqual({ kind: "default" });
    }
  });

  it("build d'essai marqué sans variable : refus qui cite les deux variables (Dock, open -a)", () => {
    for (const env of [{}, { [DEV_DATA_DIR_ENV]: "" }, { [DEV_USE_REAL_DATA_ENV]: "0" }]) {
      const r = resolveDevDataProfile({ ...base(), isPackaged: true, packagedDevProfileAllowed: true, env });
      expect(r.kind).toBe("refused");
      if (r.kind === "refused") {
        expect(r.reason).toContain(DEV_USE_REAL_DATA_ENV);
        expect(r.reason).toContain(DEV_DATA_DIR_ENV);
        expect(r.reason).toContain("build d'essai");
      }
    }
  });

  // Test existant modifié (3e relecture #607) : le vrai dossier, mais en mode « real-trial » (bandeau, MAJ coupée).
  it("build d'essai marqué avec la vraie base demandée explicitement (=1) : vrai dossier, signalé (real-trial)", () => {
    const r = resolveDevDataProfile({ ...base(), isPackaged: true, packagedDevProfileAllowed: true, env: { [DEV_USE_REAL_DATA_ENV]: "1" } });
    expect(r).toEqual({ kind: "real-trial" });
  });

  it("build de production avec =1 : rien ne change (vrai dossier, aucun signalement)", () => {
    const r = resolveDevDataProfile({ ...base(), isPackaged: true, packagedDevProfileAllowed: false, env: { [DEV_USE_REAL_DATA_ENV]: "1" } });
    expect(r).toEqual({ kind: "default" });
  });

  it("lien symbolique DANS la copie qui en sort (base, stockage) : refus au lancement", () => {
    const dehors = path.join(root, "vraie-base");
    mkdirSync(dehors, { recursive: true });
    writeFileSync(path.join(dehors, "praxia.db"), "x");
    mkdirSync(path.join(copy, "data"), { recursive: true });
    symlinkSync(path.join(dehors, "praxia.db"), path.join(copy, "data", "praxia.db"));
    const r = resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } });
    expect(r.kind).toBe("refused");
    if (r.kind === "refused") expect(r.reason).toContain(path.join("data", "praxia.db"));

    rmSync(path.join(copy, "data", "praxia.db"));
    mkdirSync(path.join(copy, "server"), { recursive: true });
    symlinkSync(dehors, path.join(copy, "server", "storage"));
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } }).kind).toBe("refused");
  });

  it("lien symbolique cassé ou relatif qui sort de la copie : refus ; lien qui reste dans la copie : accepté", () => {
    symlinkSync(path.join(root, "nulle-part"), path.join(copy, "casse"));
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } }).kind).toBe("refused");
    rmSync(path.join(copy, "casse"));
    symlinkSync("../vraie", path.join(copy, "relatif"));
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } }).kind).toBe("refused");
    rmSync(path.join(copy, "relatif"));
    mkdirSync(path.join(copy, "data"), { recursive: true });
    writeFileSync(path.join(copy, "data", "praxia.db"), "x");
    symlinkSync(path.join("data", "praxia.db"), path.join(copy, "raccourci"));
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } })).toEqual({ kind: "profile", dir: copy });
  });

  it("développement sans variable : refus (l'app non empaquetée ouvrirait la vraie base)", () => {
    for (const env of [{}, { [DEV_DATA_DIR_ENV]: "" }, { [DEV_USE_REAL_DATA_ENV]: "0" }, { [DEV_USE_REAL_DATA_ENV]: "true" }]) {
      const r = resolveDevDataProfile({ ...base(), env });
      expect(r.kind).toBe("refused");
      if (r.kind === "refused") expect(r.reason).toContain(DEV_USE_REAL_DATA_ENV);
    }
  });

  // Test existant modifié (3e relecture #607) : vrai dossier en mode « real-trial ».
  it("développement sans variable mais vraie base demandée explicitement (=1) : vrai dossier, signalé (real-trial)", () => {
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_USE_REAL_DATA_ENV]: "1" } })).toEqual({ kind: "real-trial" });
  });

  it("copie ET vraie base demandées en même temps : refus (ambigu)", () => {
    const r = resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy, [DEV_USE_REAL_DATA_ENV]: "1" } });
    expect(r.kind).toBe("refused");
  });

  it("en développement : utilise la copie", () => {
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } })).toEqual({ kind: "profile", dir: copy });
  });

  it("build d'essai non signé marqué : utilise la copie", () => {
    const r = resolveDevDataProfile({ ...base(), isPackaged: true, packagedDevProfileAllowed: true, env: { [DEV_DATA_DIR_ENV]: copy } });
    expect(r).toEqual({ kind: "profile", dir: copy });
  });

  it("build de production (non marqué) : refus, jamais ignoré en silence", () => {
    const r = resolveDevDataProfile({ ...base(), isPackaged: true, env: { [DEV_DATA_DIR_ENV]: copy } });
    expect(r.kind).toBe("refused");
  });

  it("refuse un chemin relatif, absent, ou qui est un fichier", () => {
    for (const dir of ["copie", path.join(root, "absent")]) {
      expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: dir } }).kind).toBe("refused");
    }
    const file = path.join(root, "fichier");
    writeFileSync(file, "x");
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: file } }).kind).toBe("refused");
  });

  it("refuse le vrai dossier de données, un dossier qui le contient ou qu'il contient, même par lien symbolique", () => {
    const link = path.join(root, "lien");
    symlinkSync(realUserData, link);
    const inside = path.join(realUserData, "sous");
    mkdirSync(inside);
    for (const dir of [realUserData, link, inside, root, path.join(realUserData, "..")]) {
      expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: dir } }).kind, dir).toBe("refused");
    }
  });

  it("refuse une copie dont storage.json pointe les données hors de la copie (vraie base)", () => {
    const elsewhere = path.join(root, "disque-externe");
    mkdirSync(elsewhere);
    writeFileSync(path.join(copy, "storage.json"), JSON.stringify({ version: 1, dataRoot: elsewhere }));
    const r = resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } });
    expect(r.kind).toBe("refused");

    writeFileSync(path.join(copy, "storage.json"), JSON.stringify({ version: 1, dataRoot: path.join(copy, "data") }));
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } })).toEqual({ kind: "profile", dir: copy });
  });

  it("refuse un storage.json illisible (on ne sait pas où sont les données)", () => {
    writeFileSync(path.join(copy, "storage.json"), "{pas du json");
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } }).kind).toBe("refused");
  });
  it("refuse un sous-dossier du vrai dossier nommé « ..x »", () => {
    const odd = path.join(realUserData, "..x");
    mkdirSync(odd);
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: odd } }).kind).toBe("refused");
  });

  it("refuse le vrai dossier désigné avec une autre casse (APFS insensible à la casse)", () => {
    const upper = realUserData.toUpperCase();
    let sameDir = false;
    try {
      sameDir = statSync(upper).ino === statSync(realUserData).ino;
    } catch {
      sameDir = false;
    }
    if (!sameDir) return; // système de fichiers sensible à la casse : cas impossible
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: upper } }).kind).toBe("refused");
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: path.join(upper, "..") } }).kind).toBe("refused");
  });

  it("refuse un dataRoot relatif dans storage.json (l'app le résoudrait ailleurs)", () => {
    writeFileSync(path.join(copy, "storage.json"), JSON.stringify({ version: 1, dataRoot: "data" }));
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: copy } }).kind).toBe("refused");
  });

  describe("vrai dataRoot désigné par le storage.json du vrai dossier", () => {
    let realDataRoot: string;
    beforeEach(() => {
      realDataRoot = path.join(root, "Desktop", "praxia-ia");
      mkdirSync(path.join(realDataRoot, "sous"), { recursive: true });
      writeFileSync(path.join(realUserData, "storage.json"), JSON.stringify({ version: 1, dataRoot: realDataRoot }));
    });
    const run = (dir: string) => resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: dir } });

    it("refuse le vrai dataRoot, son parent, un sous-dossier", () => {
      for (const dir of [realDataRoot, path.join(root, "Desktop"), path.join(realDataRoot, "sous")]) {
        expect(run(dir).kind, dir).toBe("refused");
      }
    });

    it("refuse un lien symbolique vers le vrai dataRoot ou l'un de ses sous-dossiers", () => {
      const l1 = path.join(root, "lien1");
      const l2 = path.join(root, "lien2");
      symlinkSync(realDataRoot, l1);
      symlinkSync(path.join(realDataRoot, "sous"), l2);
      expect(run(l1).kind).toBe("refused");
      expect(run(l2).kind).toBe("refused");
    });

    it("refuse une copie placée dans le parent du vrai dataRoot dont storage.json pointe dessus", () => {
      const parent = path.join(root, "Desktop");
      writeFileSync(path.join(parent, "storage.json"), JSON.stringify({ version: 1, dataRoot: realDataRoot }));
      expect(run(parent).kind).toBe("refused");
    });

    it("refuse un vrai storage.json illisible (on ne sait pas quoi protéger)", () => {
      writeFileSync(path.join(realUserData, "storage.json"), "{pas du json");
      expect(run(copy).kind).toBe("refused");
    });

    it("accepte une copie indépendante dont dataRoot est dans la copie", () => {
      writeFileSync(path.join(copy, "storage.json"), JSON.stringify({ version: 1, dataRoot: path.join(copy, "data") }));
      expect(run(copy)).toEqual({ kind: "profile", dir: copy });
    });
  });

  it("refuse un lien symbolique vers un sous-dossier du vrai dossier, et renvoie le chemin résolu", () => {
    const inside = path.join(realUserData, "sous");
    mkdirSync(inside);
    const link = path.join(root, "lien");
    symlinkSync(inside, link);
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: link } }).kind).toBe("refused");
    const viaLink = path.join(root, "lien-copie");
    symlinkSync(copy, viaLink);
    expect(resolveDevDataProfile({ ...base(), env: { [DEV_DATA_DIR_ENV]: viaLink } })).toEqual({ kind: "profile", dir: copy });
  });
});

describe("état distant en profil de dev", () => {
  it("hors profil de dev : aucune restriction", () => {
    for (const f of ["praxia-link-host", "vault-backup", "uninstall"] as const) {
      expect(devProfileRefusal(false, f)).toBeNull();
    }
  });

  it("profil de dev : Praxia Link, coffre en ligne et désinstallation refusés avec un message clair", () => {
    for (const f of ["praxia-link-host", "vault-backup", "uninstall"] as const) {
      const msg = devProfileRefusal(true, f);
      expect(msg, f).toMatch(/données d'essai/);
      expect(msg, f).toMatch(/désactivé/);
    }
  });

  it("profil de dev : Praxia Link en poste client refusé (tout s'écrirait sur l'hôte réel du cabinet)", () => {
    expect(devProfileRefusal(false, "praxia-link-client")).toBeNull();
    const msg = devProfileRefusal(true, "praxia-link-client");
    expect(msg).toMatch(/données d'essai/);
    expect(msg).toMatch(/poste client/);
    expect(msg).toMatch(/hôte/);
  });
});

describe("choix du stockage pendant l'essai (praxia:choose-storage)", () => {
  it("hors profil d'essai : aucune restriction", () => {
    expect(devProfileStorageRefusal(null, realUserData)).toBeNull();
  });

  it("profil d'essai : accepte la copie et un dossier dans la copie", () => {
    const sous = path.join(copy, "data");
    mkdirSync(sous);
    expect(devProfileStorageRefusal(copy, copy)).toBeNull();
    expect(devProfileStorageRefusal(copy, sous)).toBeNull();
    expect(devProfileStorageRefusal(copy, path.join(copy, "pas-encore-cree"))).toBeNull();
  });

  it("profil d'essai : refuse le vrai dossier, le vrai dataRoot, tout dossier hors de la copie", () => {
    const vraiRoot = path.join(root, "Desktop", "praxia-ia");
    mkdirSync(vraiRoot, { recursive: true });
    for (const chosen of [realUserData, vraiRoot, root, path.join(root, "ailleurs"), path.join(copy, "..", "x")]) {
      const r = devProfileStorageRefusal(copy, chosen);
      expect(r).not.toBeNull();
      expect(r).toContain(DEV_DATA_DIR_ENV);
    }
  });

  it("profil d'essai : refuse un lien symbolique placé dans la copie qui mène au vrai dataRoot", () => {
    const vraiRoot = path.join(root, "Desktop", "praxia-ia");
    mkdirSync(vraiRoot, { recursive: true });
    const lien = path.join(copy, "lien");
    symlinkSync(vraiRoot, lien);
    expect(devProfileStorageRefusal(copy, lien)).not.toBeNull();
    expect(devProfileStorageRefusal(copy, path.join(lien, "sous"))).not.toBeNull();
  });
});

describe("signalement à l'écran et mise à jour en profil d'essai", () => {
  it("mise à jour automatique refusée en profil d'essai", () => {
    expect(devProfileRefusal(false, "app-update")).toBeNull();
    expect(devProfileRefusal(true, "app-update")).toMatch(/mise à jour/);
  });

  it("titre de fenêtre préfixé en profil d'essai, inchangé sinon", () => {
    expect(devProfileWindowTitle(false, "Praxia")).toBe("Praxia");
    expect(devProfileWindowTitle(true, "Praxia")).toBe("Données d'essai — Praxia");
    expect(devProfileWindowTitle(true, "Données d'essai — Praxia")).toBe("Données d'essai — Praxia");
  });

  it("bandeau permanent : fixe, au-dessus de tout, n'intercepte pas les clics, texte explicite", () => {
    expect(DEV_PROFILE_BANNER_CSS).toContain("position: fixed");
    expect(DEV_PROFILE_BANNER_CSS).toContain("pointer-events: none");
    expect(DEV_PROFILE_BANNER_CSS).toContain("z-index: 2147483647");
    expect(DEV_PROFILE_BANNER_CSS).toContain("Données d");
  });
});

describe("build d'essai sur la VRAIE base (real-trial)", () => {
  it("bandeau distinct « Build d'essai — VRAIE base », mêmes garanties d'affichage", () => {
    const css = devTrialBannerCss("real-trial");
    expect(css).toContain("Build d’essai — VRAIE base");
    expect(css).toContain("pointer-events: none");
    expect(css).toContain("z-index: 2147483647");
    expect(devTrialBannerCss("profile")).toBe(DEV_PROFILE_BANNER_CSS);
  });

  it("titre préfixé « Build d'essai (vraie base) — »", () => {
    expect(devProfileWindowTitle(true, "Praxia", "real-trial")).toBe("Build d'essai (vraie base) — Praxia");
    expect(devProfileWindowTitle(true, "Build d'essai (vraie base) — Praxia", "real-trial")).toBe("Build d'essai (vraie base) — Praxia");
  });

  it("mise à jour automatique, Praxia Link et coffre refusés, avec un message qui nomme le build d'essai", () => {
    for (const f of ["app-update", "praxia-link-host", "praxia-link-client", "vault-backup"] as const) {
      const msg = devProfileRefusal(true, f, "real-trial");
      expect(msg).toMatch(/^Build d'essai sur la vraie base/);
    }
  });

  it("main.ts : le mode real-trial coupe la MAJ et pose le bandeau", () => {
    const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
    expect(main).toMatch(/devProfile\.kind === "real-trial"/);
    expect(main).toMatch(/appUpdatesDisabled = devTrialMode !== null/);
    expect(main).toMatch(/const mode = devTrialMode;[\s\S]{0,600}devTrialBannerCss\(mode\)/);
  });
});
