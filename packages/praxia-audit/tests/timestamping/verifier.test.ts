import { describe, expect, it } from "vitest";

import { InMemoryOtsClient } from "../../src/timestamping/opentimestamps-client.js";
import { verifyProof } from "../../src/timestamping/verifier.js";

describe("verifyProof", () => {
  it("relaie la vérification au client", async () => {
    const client = new InMemoryOtsClient();
    const hash = "1".repeat(64);
    const proof = await client.submit(hash);
    const r = await verifyProof(client, hash, proof.proof);
    expect(r.status).toBe("confirmed");
  });

  it("invalide si le proof ne correspond pas au hash", async () => {
    const client = new InMemoryOtsClient();
    const proof = await client.submit("1".repeat(64));
    const r = await verifyProof(client, "2".repeat(64), proof.proof);
    expect(r.status).toBe("invalid");
  });
});
