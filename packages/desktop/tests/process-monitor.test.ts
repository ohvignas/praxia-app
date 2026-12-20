import { describe, it, expect } from "vitest";
import {
  parseTopApps,
  extractAppName,
  appleScriptQuote,
  isSafeAppName,
  parsePressureLevel,
} from "../electron/process-monitor";

// Sortie type de `ps -xo pid=,rss=,comm=` (rss en KIO sur macOS). Les helpers
// d'une app sont des exécutables distincts MAIS sous le même bundle `*.app` → on
// agrège par bundle racine (le PREMIER `.app` du chemin).
const PS = [
  "  100 2097152 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "  101 1048576 /Applications/Google Chrome.app/Contents/Frameworks/Chrome Framework.framework/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer)",
  "  200  524288 /Applications/Safari.app/Contents/MacOS/Safari",
  "  300  262144 /Applications/Praxia.app/Contents/MacOS/Praxia",
  "  400   10240 /usr/sbin/cfprefsd",
  "  500    2048 /sbin/launchd",
].join("\n");

const KIB = 1024;

describe("extractAppName", () => {
  it("extrait le nom du bundle .app", () => {
    expect(extractAppName("/Applications/Safari.app/Contents/MacOS/Safari")).toBe("Safari");
  });
  it("prend le PREMIER .app (bundle racine) pour les helpers imbriqués", () => {
    expect(
      extractAppName(
        "/Applications/Google Chrome.app/Contents/Frameworks/x/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper",
      ),
    ).toBe("Google Chrome");
  });
  it("null si aucun .app (process système/CLI)", () => {
    expect(extractAppName("/usr/sbin/cfprefsd")).toBeNull();
  });
});

describe("parseTopApps", () => {
  it("agrège les helpers Chrome sous « Google Chrome » et convertit Kio→octets", () => {
    const apps = parseTopApps(PS, ["Praxia"], 5);
    const chrome = apps.find((a) => a.name === "Google Chrome");
    expect(chrome?.rssBytes).toBe((2097152 + 1048576) * KIB);
  });
  it("ignore les process sans .app", () => {
    const apps = parseTopApps(PS, ["Praxia"], 5);
    expect(apps.some((a) => a.name === "cfprefsd" || a.name === "launchd")).toBe(false);
  });
  it("exclut sa propre app", () => {
    const apps = parseTopApps(PS, ["Praxia"], 5);
    expect(apps.some((a) => a.name === "Praxia")).toBe(false);
  });
  it("trie par RSS décroissant", () => {
    const apps = parseTopApps(PS, ["Praxia"], 5);
    expect(apps.map((a) => a.name)).toEqual(["Google Chrome", "Safari"]);
  });
  it("respecte la limite", () => {
    expect(parseTopApps(PS, ["Praxia"], 1).map((a) => a.name)).toEqual(["Google Chrome"]);
  });
  it("pid représentatif = celui du plus gros process du groupe", () => {
    const chrome = parseTopApps(PS, ["Praxia"], 5).find((a) => a.name === "Google Chrome");
    expect(chrome?.pid).toBe(100); // 2097152 > 1048576
  });
  it("entrée vide → liste vide (best-effort)", () => {
    expect(parseTopApps("", [], 5)).toEqual([]);
  });
});

describe("appleScriptQuote (anti-injection AppleScript)", () => {
  it("entoure de guillemets", () => {
    expect(appleScriptQuote("Safari")).toBe('"Safari"');
  });
  it("échappe backslash et guillemet", () => {
    expect(appleScriptQuote('a"b\\c')).toBe('"a\\"b\\\\c"');
  });
});

describe("parsePressureLevel (sysctl macOS)", () => {
  it("parse '1\\n' → 1", () => expect(parsePressureLevel("1\n")).toBe(1));
  it("parse '4' → 4", () => expect(parsePressureLevel("4")).toBe(4));
  it("garbage → null", () => expect(parsePressureLevel("nope")).toBeNull());
  it("vide → null", () => expect(parsePressureLevel("")).toBeNull());
});

describe("isSafeAppName (validation de l'argument IPC)", () => {
  it("accepte un nom d'app normal", () => {
    expect(isSafeAppName("Google Chrome")).toBe(true);
  });
  it("refuse vide / non-string / trop long", () => {
    expect(isSafeAppName("")).toBe(false);
    expect(isSafeAppName(123 as unknown as string)).toBe(false);
    expect(isSafeAppName("x".repeat(200))).toBe(false);
  });
  it("refuse les caractères de contrôle (newline)", () => {
    expect(isSafeAppName("Safari\nquit app \"Finder\"")).toBe(false);
  });
});
