import { describe, expect, it } from "vitest";

import { CHARTER_TEXT_SHA256, CHARTER_VERSION as MAIN_CHARTER_VERSION } from "../../../../electron/charter-current";
import { CHARTER_VERSION, charterTextSha256 } from "../charter-content";

// Le principal juge « charte acceptée » d'après ces constantes : elles doivent décrire le texte affiché.
// Ce test casse dès qu'un mot de la charte change : mettre à jour l'empreinte ET la version (nouvel accord demandé).
describe("charte en vigueur partagée avec le principal", () => {
  it("même version côté interface et côté principal", () => {
    expect(CHARTER_VERSION).toBe(MAIN_CHARTER_VERSION);
  });

  it("l'empreinte du principal est celle du texte affiché", async () => {
    expect(await charterTextSha256()).toBe(CHARTER_TEXT_SHA256);
  });
});
