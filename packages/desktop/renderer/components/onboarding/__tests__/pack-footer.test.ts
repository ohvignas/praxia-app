// Bouton du pied à l'étape Bibliothèque : « Continuer sans bibliothèque » est réservé au compte gratuit (ce n'est pas
// un « Passer » : jamais pour un compte payant, en production comme en développement) ; un compte payant dont la
// bibliothèque ne répond pas n'a que « Réessayer ».
import { describe, it, expect } from "vitest";
import { packFooterAction } from "../pack-footer";
import type { LegalApiHealthResult } from "../../../praxia-bridge.d";

const at = "2026-11-25T12:00:00.000Z";
const OK = { kind: "ok", checkedAt: at, health: {} } as unknown as LegalApiHealthResult;
const OFFLINE: LegalApiHealthResult = { kind: "offline", checkedAt: at };
const HTTP: LegalApiHealthResult = { kind: "error", checkedAt: at, reason: "http" };
const INVALID: LegalApiHealthResult = { kind: "error", checkedAt: at, reason: "invalid_response" };
const DISABLED: LegalApiHealthResult = { kind: "error", checkedAt: at, reason: "disabled" };

describe("packFooterAction", () => {
  it("compte gratuit : « Continuer sans bibliothèque », quel que soit l'état du service", () => {
    for (const h of [null, OK, OFFLINE, HTTP, DISABLED]) expect(packFooterAction("gratuit", h)).toBe("continue-without");
  });

  it("compte payant, service injoignable ou en erreur : « Réessayer » seulement", () => {
    for (const h of [OFFLINE, HTTP, INVALID]) expect(packFooterAction("payant", h)).toBe("retry");
  });

  it("compte payant, service joignable, en cours de lecture ou désactivé par réglage : « Suivant »", () => {
    for (const h of [OK, null, DISABLED]) expect(packFooterAction("payant", h)).toBe("next");
  });

  it("compte payant : jamais « Continuer sans bibliothèque »", () => {
    for (const h of [null, OK, OFFLINE, HTTP, INVALID, DISABLED]) expect(packFooterAction("payant", h)).not.toBe("continue-without");
  });
});
