import { describe, expect, it } from "vitest";
import { storageRefusalMessage } from "./storage-refusal-copy";

const GIB = 1024 ** 3;

// Le principal ne renvoie qu'un code (spec #643 §3.3) : chaque code a la phrase exacte de la spec §7.2.
describe("storageRefusalMessage (spec #643 §7.2, mot pour mot)", () => {
  it.each([
    ["trial-profile", "Mode essai : choisissez un dossier situé dans la copie d'essai."],
    ["probe-mode", "Mode sonde : le choix du stockage est désactivé."],
    ["not-writable", "Praxia ne peut pas écrire dans ce dossier. Choisissez un dossier dont vous êtes propriétaire."],
    [
      "cloud-synced",
      "Ce dossier est synchronisé avec un service en ligne (iCloud, Dropbox, OneDrive, Google Drive) : vos dossiers clients quitteraient ce Mac. Choisissez un dossier local.",
    ],
    ["symlink", "Ce dossier est un alias ou un lien symbolique. Choisissez le dossier réel."],
    ["outside-home", "Choisissez un dossier situé dans votre dossier personnel."],
    ["missing", "Ce dossier n'existe plus. Choisissez-en un autre."],
    ["unknown", "Ce dossier ne peut pas accueillir les données de Praxia. Choisissez-en un autre."],
  ] as const)("%s", (code, text) => {
    expect(storageRefusalMessage({ code })).toBe(text);
  });
  it("insufficient-space avec les octets", () => {
    expect(storageRefusalMessage({ code: "insufficient-space", availableBytes: 2 * GIB, requiredBytes: 9.5 * GIB })).toMatch(
      /^Il n'y a pas assez de place sur ce disque : 2\s*Go libres, 9,5\s*Go nécessaires\.$/,
    );
  });
  it("insufficient-space sans octets", () => {
    expect(storageRefusalMessage({ code: "insufficient-space" })).toBe("Il n'y a pas assez de place sur ce disque.");
  });
});
