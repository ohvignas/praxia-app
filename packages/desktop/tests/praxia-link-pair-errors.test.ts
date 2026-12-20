import { describe, expect, it } from "vitest";

import { mapPairError } from "../electron/praxia-link/pairing-client.js";

// Le serveur distingue désormais l'invitation expirée (y compris une ancienne invitation de
// 7 jours) : le poste client doit afficher le message « invalide ou expiré », pas « échec ».
describe("praxia-link pairing client — erreurs d'appairage", () => {
  it("invite_expired → invalid_invite (message « invalide ou expiré »)", () => {
    expect(mapPairError("invite_expired")).toBe("invalid_invite");
  });

  it("invalid_invite reste invalid_invite", () => {
    expect(mapPairError("invalid_invite")).toBe("invalid_invite");
  });
});
