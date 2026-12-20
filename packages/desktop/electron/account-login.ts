// Connexion compte praxia.illith.com + récupération de la clé de licence du
// membre (onboarding step ② « Compte »). Le main POST /api/auth/login (throttle
// + TOTP gérés côté portail), rejoue le cookie de session sur
// GET /api/account/license, et renvoie la clé au flux d'activation existant.
// SÉCURITÉ : email/password/totpCode/licenseKey ne sont JAMAIS journalisés.

export type LoginFetchError =
  | "invalid_credentials"
  | "totp_required"
  | "no_license"
  | "network"
  | "unknown";

export type LoginAndFetchLicenseResult =
  | { ok: true; licenseKey: string }
  | { ok: false; error: LoginFetchError };

const SESSION_COOKIE_NAME = "praxia_portal_session";

/**
 * Extrait le segment `praxia_portal_session=…` parmi les en-têtes Set-Cookie.
 * Plusieurs cookies peuvent être posés : `Headers.get("set-cookie")` les replie
 * en une seule chaîne séparée par des virgules (ambiguë car les attributs
 * `Expires=...,` contiennent eux-mêmes des virgules). On privilégie donc
 * `getSetCookie()` (undici / Node fetch) qui rend un tableau non ambigu, avec
 * repli sur le découpage de la chaîne repliée.
 */
function extractSessionCookie(headers: Headers): string {
  const raw = headers as Headers & { getSetCookie?: () => string[] };
  const list =
    typeof raw.getSetCookie === "function"
      ? raw.getSetCookie()
      : (headers.get("set-cookie") ?? "").split(/,(?=\s*[^=;,\s]+=)/);
  for (const entry of list) {
    const segment = entry.split(";")[0]?.trim() ?? "";
    if (segment.startsWith(`${SESSION_COOKIE_NAME}=`)) return segment;
  }
  return "";
}

export async function loginAndFetchLicense(i: {
  portalUrl: string;
  email: string;
  password: string;
  totpCode?: string;
  fetchImpl?: typeof fetch;
}): Promise<LoginAndFetchLicenseResult> {
  const f = i.fetchImpl ?? fetch;
  try {
    // POST /api/auth/login → 200 {ok:true} + set-cookie praxia_portal_session=…
    // Échecs : 401 {error:"invalid_credentials"|"totp_required"}, 429 {error:"too_many_attempts"}.
    const login = await f(`${i.portalUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: i.email,
        password: i.password,
        ...(i.totpCode ? { totpCode: i.totpCode } : {}),
      }),
    });
    if (!login.ok) {
      const body = (await login.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: body.error === "totp_required" ? "totp_required" : "invalid_credentials",
      };
    }
    const cookie = extractSessionCookie(login.headers);
    const lic = await f(`${i.portalUrl}/api/account/license`, { headers: { cookie } });
    if (lic.status === 404) return { ok: false, error: "no_license" };
    if (!lic.ok) return { ok: false, error: "unknown" };
    const body = (await lic.json()) as { licenseKey?: unknown };
    if (typeof body.licenseKey !== "string" || body.licenseKey.length === 0) {
      return { ok: false, error: "unknown" };
    }
    return { ok: true, licenseKey: body.licenseKey };
  } catch {
    return { ok: false, error: "network" };
  }
}
