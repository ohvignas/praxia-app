// Mode sonde (`--praxia-probe-user-data=<dir>`) : la sonde de sortie (`scripts/release/lib-smoke.sh`) lance l'app
// SIGNÉE sur un dossier jetable. Le drapeau n'est accepté que pour un dossier absolu, réel (aucun lien), strictement
// sous un dossier temporaire fixé par le SYSTÈME (jamais par TMPDIR), hors du vrai profil et de son dataRoot, et vide :
// sinon l'app refuse et s'arrête, sans jamais retomber sur le vrai dossier de données.
// Home, profil et racine temporaire sont FACTICES (sous $TMPDIR) : le vrai profil n'est jamais ouvert.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { devProfileRefusal, devProfileWindowTitle, devTrialBannerCss } from "../electron/dev-data-profile";
import {
  PROBE_FLAG,
  PROBE_FLAG_TOKEN,
  PROBE_NONCE_FLAG,
  PROBE_READY_FILE,
  probeReadyText,
  readStorageJsonFile,
  resolveProbeMode,
  systemTempRoots,
} from "../electron/probe-mode";

const NONCE = "0123456789abcdef0123456789abcdef";
let tmp: string;
let probe: string;
let home: string;
let profile: string;

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "praxia-probe-mode-")));
  probe = path.join(tmp, "user-data");
  mkdirSync(probe);
  // Home factice SOUS la racine temporaire factice : le cas le plus dangereux (profil atteignable sous la racine).
  home = path.join(tmp, "home");
  profile = path.join(home, "Library", "Application Support", "@praxia", "desktop");
  mkdirSync(path.join(profile, "Crashpad", "pending"), { recursive: true });
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

type Extra = Partial<{ homedir: string; readStorageJson: (f: string) => string | null; roots: string[]; uid: number }>;
const argv = (...extra: string[]) => ["/Applications/Praxia.app/Contents/MacOS/Praxia", ...extra];
// Le jeton par exécution est ajouté quand le drapeau de sonde est présent et qu'aucun jeton n'est donné.
const withNonce = (args: string[]) =>
  args.some((a) => a.startsWith(PROBE_FLAG)) && !args.some((a) => a.startsWith(PROBE_NONCE_FLAG))
    ? [...args, `${PROBE_NONCE_FLAG}=${NONCE}`]
    : args;
const resolve = (args: string[], env: NodeJS.ProcessEnv = {}, base = tmp, extra: Extra = {}) =>
  resolveProbeMode({
    argv: withNonce(args),
    env,
    systemTmpRoots: () => extra.roots ?? [base],
    homedir: () => extra.homedir ?? home,
    readStorageJson: extra.readStorageJson ?? readStorageJsonFile,
    uid: () => extra.uid ?? (process.getuid?.() ?? -1),
  });
const refused = (args: string[], env: NodeJS.ProcessEnv = {}, base = tmp, extra: Extra = {}) => {
  const r = resolve(args, env, base, extra);
  expect(r.kind).toBe("refused");
  return r.kind === "refused" ? r.reason : "";
};
const ok = (dir: string) => ({ kind: "probe", dir, nonce: NONCE });

describe("resolveProbeMode", () => {
  it("sans le drapeau : aucun mode sonde", () => {
    expect(resolve(argv())).toEqual({ kind: "none" });
    expect(resolve(argv("--user-data-dir=/tmp/x"))).toEqual({ kind: "none" });
  });

  it("dossier absolu, réel, sous le dossier temporaire, vide : accepté", () => {
    expect(resolve(argv(`${PROBE_FLAG}=${probe}`))).toEqual(ok(probe));
  });

  it("le dossier temporaire donné par un lien (macOS : /var → /private/var) est résolu avant la comparaison", () => {
    const link = path.join(tmp, "lien-vers-tmp");
    symlinkSync(tmp, link);
    expect(resolve(argv(`${PROBE_FLAG}=${probe}`), {}, link)).toEqual(ok(probe));
  });

  it("hors du dossier temporaire, ou le dossier temporaire lui-même : refusé", () => {
    const other = realpathSync(mkdtempSync(path.join(tmpdir(), "praxia-probe-other-")));
    try {
      const inner = path.join(other, "user-data");
      mkdirSync(inner);
      expect(refused(argv(`${PROBE_FLAG}=${inner}`))).toMatch(/dossier temporaire/);
      expect(refused(argv(`${PROBE_FLAG}=${tmp}`), {}, tmp)).toMatch(/dossier temporaire/);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("dossier non vide : refusé (jamais un vrai profil)", () => {
    writeFileSync(path.join(probe, "storage.json"), "{}");
    expect(refused(argv(`${PROBE_FLAG}=${probe}`))).toMatch(/vide/);
  });

  it("lien symbolique, chemin relatif, « .. » ou barre finale : refusé", () => {
    const link = path.join(tmp, "lien");
    symlinkSync(probe, link);
    expect(refused(argv(`${PROBE_FLAG}=${link}`))).toMatch(/réel/);
    expect(refused(argv(`${PROBE_FLAG}=user-data`))).toMatch(/absolu/);
    expect(refused(argv(`${PROBE_FLAG}=${tmp}/x/../user-data`))).toMatch(/réel/);
    expect(refused(argv(`${PROBE_FLAG}=${probe}/`))).toMatch(/réel/);
  });

  it("dossier absent, fichier ordinaire ou valeur vide : refusé", () => {
    expect(refused(argv(`${PROBE_FLAG}=${path.join(tmp, "absent")}`))).toMatch(/introuvable/);
    const file = path.join(tmp, "fichier");
    writeFileSync(file, "");
    expect(refused(argv(`${PROBE_FLAG}=${file}`))).toMatch(/pas un dossier/);
    expect(refused(argv(`${PROBE_FLAG}=`))).toMatch(/valeur/);
    expect(refused(argv(PROBE_FLAG, probe))).toMatch(/valeur/);
  });

  it("drapeau répété : refusé", () => {
    expect(refused(argv(`${PROBE_FLAG}=${probe}`, `${PROBE_FLAG}=${probe}`))).toMatch(/une seule fois/);
  });

  it("combiné à un mode d'essai par variable d'environnement : refusé", () => {
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), { PRAXIA_DEV_USER_DATA_DIR: "/x" })).toMatch(/PRAXIA_DEV_USER_DATA_DIR/);
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), { PRAXIA_DEV_USE_REAL_DATA: "1" })).toMatch(/PRAXIA_DEV_USE_REAL_DATA/);
  });

  it("le refus nomme le drapeau, pour que l'erreur soit comprise depuis le journal", () => {
    expect(refused(argv(`${PROBE_FLAG}=relatif`))).toContain(PROBE_FLAG);
  });

  // --- Relecture B1 : racine temporaire fixée par le système, vrai profil et dataRoot exclus, casse ignorée ---

  it("TMPDIR falsifié : sans effet, seule la racine donnée par le système compte", () => {
    const desktop = path.join(home, "Desktop");
    const inner = path.join(desktop, "praxia-ia", "vide");
    mkdirSync(inner, { recursive: true });
    const sys = path.join(tmp, "sys");
    mkdirSync(sys);
    expect(refused(argv(`${PROBE_FLAG}=${inner}`), { TMPDIR: desktop }, tmp, { roots: [sys] })).toMatch(
      /dossier temporaire du système/,
    );
  });

  it("racine temporaire du système introuvable : refus fermé", () => {
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { roots: [] })).toMatch(/dossier temporaire du système/);
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { roots: [path.join(tmp, "absente")] })).toMatch(
      /dossier temporaire du système/,
    );
  });

  it("sous-dossier vide du vrai profil (Crashpad/pending) : refusé même sous la racine temporaire", () => {
    expect(refused(argv(`${PROBE_FLAG}=${path.join(profile, "Crashpad", "pending")}`))).toMatch(/vrai profil/);
  });

  it("variantes du nom du profil (Praxia, com.illith.praxia) protégées aussi", () => {
    for (const name of ["Praxia", "com.illith.praxia"]) {
      const inner = path.join(home, "Library", "Application Support", name, "vide");
      mkdirSync(inner, { recursive: true });
      expect(refused(argv(`${PROBE_FLAG}=${inner}`))).toMatch(/vrai profil/);
    }
  });

  it("parent du vrai profil (même absent) : refusé", () => {
    const zone = path.join(tmp, "zone");
    mkdirSync(zone);
    const fakeHome = path.join(zone, "h"); // home dont le profil n'existe pas encore
    expect(refused(argv(`${PROBE_FLAG}=${zone}`), {}, tmp, { homedir: fakeHome })).toMatch(/vrai profil/);
  });

  it("home lu depuis le système (getpwuid), non vide et absolu, sinon refus", () => {
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { homedir: "" })).toMatch(/home/);
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { homedir: "relatif" })).toMatch(/home/);
  });

  it("enfant du dataRoot désigné par le vrai storage.json : refusé", () => {
    const root = path.join(home, "Desktop", "praxia-ia");
    mkdirSync(path.join(root, "vide"), { recursive: true });
    writeFileSync(path.join(profile, "storage.json"), JSON.stringify({ version: 1, dataRoot: root }));
    expect(refused(argv(`${PROBE_FLAG}=${path.join(root, "vide")}`))).toMatch(/dataRoot/);
  });

  it("parent du dataRoot (même absent) : refusé", () => {
    const zone = path.join(tmp, "zone");
    mkdirSync(zone);
    writeFileSync(path.join(profile, "storage.json"), JSON.stringify({ version: 1, dataRoot: path.join(zone, "praxia-ia") }));
    expect(refused(argv(`${PROBE_FLAG}=${zone}`))).toMatch(/dataRoot/);
  });

  it("vrai storage.json illisible, mal formé ou dataRoot relatif : refus fermé", () => {
    writeFileSync(path.join(profile, "storage.json"), "{pas du json");
    expect(refused(argv(`${PROBE_FLAG}=${probe}`))).toMatch(/storage\.json/);
    writeFileSync(path.join(profile, "storage.json"), JSON.stringify({ dataRoot: "relatif/praxia-ia" }));
    expect(refused(argv(`${PROBE_FLAG}=${probe}`))).toMatch(/storage\.json/);
    const eacces = () => {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    };
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { readStorageJson: eacces })).toMatch(/storage\.json/);
  });

  it("le vrai storage.json est lu sans rien créer ni modifier", () => {
    const seen: string[] = [];
    const reader = (f: string) => {
      seen.push(f);
      return readStorageJsonFile(f);
    };
    expect(resolve(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { readStorageJson: reader })).toEqual(ok(probe));
    expect(seen).toContain(path.join(profile, "storage.json"));
    expect(existsSync(path.join(profile, "storage.json"))).toBe(false);
  });

  it("casse différente (APFS) : vrai profil et dataRoot reconnus quand même", () => {
    // Le dossier temporaire factice est sur le même volume que $TMPDIR ; sur un volume sensible à la casse, la
    // variante en majuscules n'existe pas et le dossier est refusé plus tôt (introuvable) : refus dans les deux cas.
    const upper = path.join(tmp, "HOME", "Library", "Application Support", "@PRAXIA", "Desktop", "Crashpad", "pending");
    const caseInsensitive = existsSync(upper);
    expect(refused(argv(`${PROBE_FLAG}=${upper}`))).toMatch(caseInsensitive ? /vrai profil/ : /introuvable/);
    const root = path.join(tmp, "data", "praxia-ia");
    mkdirSync(path.join(root, "vide"), { recursive: true });
    writeFileSync(path.join(profile, "storage.json"), JSON.stringify({ dataRoot: path.join(tmp, "DATA", "Praxia-IA") }));
    if (caseInsensitive) expect(refused(argv(`${PROBE_FLAG}=${path.join(root, "vide")}`))).toMatch(/dataRoot/);
  });

  it("jeton par exécution exigé : 32 à 64 caractères hexadécimaux, une seule fois", () => {
    const dir = `${PROBE_FLAG}=${probe}`;
    expect(refused(argv(dir, `${PROBE_NONCE_FLAG}=`))).toMatch(/jeton/);
    expect(refused(argv(dir, `${PROBE_NONCE_FLAG}=court`))).toMatch(/jeton/);
    expect(refused(argv(dir, `${PROBE_NONCE_FLAG}=${NONCE}`, `${PROBE_NONCE_FLAG}=${NONCE}`))).toMatch(/jeton/);
    const sansJeton = resolveProbeMode({
      argv: argv(dir),
      env: {},
      systemTmpRoots: () => [tmp],
      homedir: () => home,
      readStorageJson: readStorageJsonFile,
    });
    expect(sansJeton.kind === "refused" ? sansJeton.reason : "").toMatch(/jeton/);
  });

  it("trace probe-ready : jeton fixe, jeton de l'exécution et état du Trousseau factice", () => {
    expect(probeReadyText(NONCE, true)).toBe(`${PROBE_FLAG_TOKEN}\nnonce=${NONCE}\nmock-keychain=1\n`);
    expect(probeReadyText(NONCE, false)).toContain("mock-keychain=0");
  });
});

describe("systemTempRoots", () => {
  it.skipIf(process.platform !== "darwin")("racine donnée par le système, identique quel que soit TMPDIR", () => {
    const before = systemTempRoots();
    const saved = process.env.TMPDIR;
    process.env.TMPDIR = home;
    try {
      expect(systemTempRoots()).toEqual(before);
    } finally {
      if (saved === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved;
    }
    expect(before).toContain("/private/tmp");
    expect(before.some((r) => /^\/private\/var\/folders\/.+\/T$/.test(r))).toBe(true);
    expect(before).not.toContain(realpathSync(home));
  });
});

describe("mode sonde affiché et désactivations", () => {
  it("drapeau, jeton et trace stables (lus par la sonde de sortie)", () => {
    expect(PROBE_FLAG).toBe("--praxia-probe-user-data");
    expect(PROBE_NONCE_FLAG).toBe("--praxia-probe-nonce");
    expect(PROBE_FLAG_TOKEN).toBe("praxia-probe-user-data/v1");
    expect(PROBE_READY_FILE).toBe("probe-ready");
  });

  it("pastille « Sonde » et titre préfixé", () => {
    expect(devTrialBannerCss("probe")).toContain("Sonde");
    expect(devProfileWindowTitle(true, "Praxia", "probe")).toMatch(/^Sonde/);
  });

  it("mise à jour automatique, Link et coffre désactivés, avec un message qui nomme le mode sonde", () => {
    for (const feature of ["app-update", "praxia-link-host", "praxia-link-client"] as const) {
      expect(devProfileRefusal(true, feature, "probe")).toMatch(/sonde/i);
    }
  });
});

// Relecture du 2026-11-25 (mineurs) : propriétaire et droits des dossiers, nom de profil « Electron », NFC/NFD,
// échec de getconf injectable.
describe("resolveProbeMode — propriétaire et droits jusqu'à la racine temporaire", () => {
  it("dossier inscriptible par le groupe ou par les autres : refusé", () => {
    for (const mode of [0o775, 0o757, 0o777]) {
      chmodSync(probe, mode);
      expect(refused(argv(`${PROBE_FLAG}=${probe}`))).toMatch(/inscriptible par d'autres/);
    }
  });

  it("parent intermédiaire (sous la racine) inscriptible par d'autres : refusé", () => {
    const mid = path.join(tmp, "mid");
    const inner = path.join(mid, "user-data");
    mkdirSync(inner, { recursive: true });
    chmodSync(mid, 0o777);
    expect(refused(argv(`${PROBE_FLAG}=${inner}`))).toMatch(/inscriptible par d'autres/);
  });

  it("dossier d'un autre utilisateur : refusé", () => {
    const me = process.getuid?.() ?? 0;
    expect(refused(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { uid: me + 1 })).toMatch(/appartenir à l'utilisateur courant/);
  });

  it("la racine elle-même (cas /private/tmp, 1777 et root) n'est pas exigée à soi", () => {
    chmodSync(tmp, 0o1777);
    try {
      expect(resolve(argv(`${PROBE_FLAG}=${probe}`))).toEqual(ok(probe));
    } finally {
      chmodSync(tmp, 0o700);
    }
  });
});

describe("resolveProbeMode — nom de profil Electron", () => {
  it("« Electron » (userData d'une app Electron sans nom) : protégé", () => {
    const inner = path.join(home, "Library", "Application Support", "Electron", "vide");
    mkdirSync(inner, { recursive: true });
    expect(refused(argv(`${PROBE_FLAG}=${inner}`))).toMatch(/vrai profil/);
  });
});

// APFS (macOS) ignore la forme de normalisation : « André » NFC et NFD désignent le même dossier. Sous Linux (ext4,
// vérificateur), ce sont deux dossiers distincts : ces cas n'y ont pas de sens. Sautés hors darwin, déclarés dans
// scripts/ci/allowed-skips.json.
describe.skipIf(process.platform !== "darwin")("resolveProbeMode — chemins normalisés (NFC/NFD) avant comparaison", () => {
  const nfd = "Andre\u0301"; // « André » décomposé (forme stockée par certains outils)
  const nfc = "Andr\u00e9"; // « André » composé

  it("racine temporaire en NFD, dossier donné en NFC : accepté (même dossier)", () => {
    const root = path.join(tmp, nfd);
    mkdirSync(path.join(root, "user-data"), { recursive: true });
    const given = path.join(tmp, nfc, "user-data");
    const r = resolve(argv(`${PROBE_FLAG}=${given}`), {}, tmp, { roots: [root] });
    expect(r.kind).toBe("probe");
  });

  it("home en NFD, dossier donné en NFC dans le vrai profil : refusé", () => {
    const accentHome = path.join(tmp, nfd);
    const inner = path.join(accentHome, "Library", "Application Support", "Praxia", "vide");
    mkdirSync(inner, { recursive: true });
    const given = path.join(tmp, nfc, "Library", "Application Support", "Praxia", "vide");
    expect(refused(argv(`${PROBE_FLAG}=${given}`), {}, tmp, { homedir: accentHome })).toMatch(/vrai profil/);
  });

  it("dataRoot en NFC (storage.json), dossier en NFD : refusé", () => {
    const data = path.join(tmp, nfd, "donnees");
    mkdirSync(data, { recursive: true });
    writeFileSync(path.join(profile, "storage.json"), JSON.stringify({ dataRoot: path.join(tmp, nfc) }));
    expect(refused(argv(`${PROBE_FLAG}=${data}`))).toMatch(/dataRoot/);
  });
});

describe("systemTempRoots — getconf injectable", () => {
  const failingGetconf = () => {
    throw new Error("getconf absent");
  };

  it("getconf en échec : /private/tmp seule (repli fermé)", () => {
    expect(systemTempRoots(failingGetconf)).toEqual(["/private/tmp"]);
  });

  // Sous un bac à sable dont TMPDIR est sous /private/tmp, ce cas ne peut pas être construit : sauté, jamais faussé.
  it.skipIf(realpathSync(tmpdir()).startsWith("/private/tmp/"))(
    "getconf en échec : un dossier sous /var/folders est alors refusé",
    () => {
      const roots = systemTempRoots(failingGetconf);
      expect(refused(argv(`${PROBE_FLAG}=${probe}`), {}, tmp, { roots })).toMatch(/dossier temporaire du système/);
    },
  );

  it("getconf qui rend un chemin relatif ou vide : ignoré", () => {
    expect(systemTempRoots(() => "relatif/T")).toEqual(["/private/tmp"]);
    expect(systemTempRoots(() => "")).toEqual(["/private/tmp"]);
  });

  it("getconf qui rend un chemin introuvable : ignoré, sans exception", () => {
    expect(systemTempRoots(() => path.join(tmp, "introuvable"))).toEqual(["/private/tmp"]);
  });
});
