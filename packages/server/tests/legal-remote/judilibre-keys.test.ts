// Clés de version Judilibre produites par le constructeur des bases serveur (pack `judilibre:`, amont `judilibre-<cour>:`) :
// toutes lisibles par identifiant depuis l'app, y compris la Cassation lue en amont (`judilibre-cc:`, 2026-12-04).
import { describe, expect, it } from "vitest";
import { isClientDocumentId } from "../../src/legal-remote/read-document";
import { unreadableServerKeyPrefix } from "../../src/legal-remote/server-limits";

const ID = "5fca1234abcd5fca1234abcd";

describe("clés de version Judilibre", () => {
  it.each(["judilibre", "judilibre-cc", "judilibre-ca", "judilibre-tj", "judilibre-tcom"])("%s: est lisible depuis l'app", (prefix) => {
    expect(isClientDocumentId(`${prefix}:${ID}`)).toBe(true);
    expect(unreadableServerKeyPrefix(`${prefix}:${ID}`)).toBeNull();
  });

  it("refuse une juridiction Judilibre inconnue ou un identifiant mal formé", () => {
    expect(isClientDocumentId(`judilibre-cph:${ID}`)).toBe(false);
    expect(isClientDocumentId("judilibre-cc:21-12.345")).toBe(false);
  });
});
