// Revalidation périodique d'une licence déjà activée (siège révoqué, siège
// pris par un autre appareil, ou refresh last_seen_at côté portail).
//
// Appelle le même endpoint que `activateLicense` :
//   POST {baseUrl}/api/license/validate  body { key, deviceId }
// Le portail (`packages/praxia-portal`) répond 200 + { valid, status, … }
// pour les issues métier (`revoked`, `seat_in_use`, `active`, …). Seul un
// corps portail explicite `status: "revoked"` (quel que soit le code HTTP)
// révoque ; 401/403 sans corps portail (proxy, WAF, portail captif),
// maintenance, statut inconnu, timeout ou échec réseau → "network" (cache
// conservé, grâce 7 j). Ne throw jamais.
//
// SÉCURITÉ : `licenseKey` n'est JAMAIS journalisée.

export type RevalidateLicenseError = "revoked" | "seat_in_use" | "network";

export type RevalidateLicenseResult =
  | { ok: true }
  | { ok: false; error: RevalidateLicenseError };

const REVALIDATE_TIMEOUT_MS = 15_000;

export async function revalidateLicense(input: {
  baseUrl: string;
  licenseKey: string;
  deviceId: string;
  fetchImpl?: typeof fetch;
}): Promise<RevalidateLicenseResult> {
  const doFetch = input.fetchImpl ?? fetch;
  try {
    const response = await doFetch(`${stripTrailingSlash(input.baseUrl)}/api/license/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ key: input.licenseKey, deviceId: input.deviceId }),
      signal: AbortSignal.timeout(REVALIDATE_TIMEOUT_MS),
    });
    const parsed = (await response.json().catch(() => null)) as unknown;
    return mapPortalBody(parsed, response.ok);
  } catch {
    return { ok: false, error: "network" };
  }
}

function mapPortalBody(parsed: unknown, httpOk: boolean): RevalidateLicenseResult {
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "network" };
  }
  const body = parsed as { valid?: unknown; status?: unknown };
  if (httpOk && body.valid === true) return { ok: true };
  if (body.status === "seat_in_use") return { ok: false, error: "seat_in_use" };
  if (body.status === "revoked") return { ok: false, error: "revoked" };
  return { ok: false, error: "network" };
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}
