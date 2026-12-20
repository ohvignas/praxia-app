import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { signCanonical, verifyCanonical } from "./manifest.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ type: "spki", format: "pem" }).toString();
const priv = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

describe("signCanonical / verifyCanonical (index des deltas)", () => {
  it("round-trip valide", () => {
    const index = { deltas: [{ fromVersion: "2026.05.01", toVersion: "2026.06.01", path: "delta/2026.05.01-2026.06.01" }] };
    const sig = signCanonical(index, priv);
    expect(verifyCanonical(index, sig, pub)).toBe(true);
  });

  it("détecte une redirection (path modifié)", () => {
    const index = { deltas: [{ fromVersion: "a", toVersion: "b", path: "delta/a-b" }] };
    const sig = signCanonical(index, priv);
    const tampered = { deltas: [{ fromVersion: "a", toVersion: "b", path: "delta/EVIL" }] };
    expect(verifyCanonical(tampered, sig, pub)).toBe(false);
  });

  it("ordre des clés indifférent (canonical JSON)", () => {
    const sig = signCanonical({ x: 1, y: 2 }, priv);
    expect(verifyCanonical({ y: 2, x: 1 }, sig, pub)).toBe(true);
  });
});
