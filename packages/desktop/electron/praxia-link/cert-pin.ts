import { createHash, X509Certificate } from "node:crypto";

/** SHA-256 SPKI pin (base64url) for certificate pinning at pair time. */
export function computeSpkiPin(certificatePemOrDer: string | Buffer): string {
  const cert =
    typeof certificatePemOrDer === "string"
      ? new X509Certificate(certificatePemOrDer)
      : new X509Certificate(certificatePemOrDer);

  const spki = cert.publicKey.export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("base64url");
}
