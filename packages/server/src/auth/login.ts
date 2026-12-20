// Handler login : POST /v1/auth/login.
//
// - Rate limit 5 tentatives / 5 min par IP (DI sur RateLimiter)
// - Échecs loggés dans audit_log via ServerAuditLogger
// - Mot de passe vérifié avec scrypt timing-safe
// - JWT HS256 retourné si succès
import { LoginRequest, type LoginResponse, type Role, type UserRecord } from "./types.js";
import { verifyPassword } from "./password.js";
import { DEFAULT_TTL_SECONDS, signJwt, verifyJwt } from "./jwt.js";
import type { ServerAuditLogger } from "../api/v1/openai/handler-context.js";

export interface UserStore {
  findByEmail(email: string): Promise<UserRecord | null>;
}

/** Rate limiter par clé arbitraire (IP, email). */
export interface RateLimiter {
  /** Retourne true si la requête est autorisée. */
  allow(key: string): Promise<{ allowed: boolean; retryAfterSeconds?: number }>;
  /** Signale une tentative ratée (peut déclencher un throttle). */
  reportFailure(key: string): Promise<void>;
  /** Reset le compteur après un succès. */
  reportSuccess(key: string): Promise<void>;
}

export interface LoginContext {
  users: UserStore;
  audit: ServerAuditLogger;
  rate: RateLimiter;
  jwtSecret: string | Buffer;
  ttlSeconds?: number;
}

export type LoginOutcome =
  | { ok: true; status: 200; body: LoginResponse }
  | {
      ok: false;
      status: 400 | 401 | 429;
      body: { error: { message: string; type: string; retry_after_seconds?: number } };
    };

export async function handleLogin(
  rawBody: unknown,
  ip: string,
  ctx: LoginContext,
): Promise<LoginOutcome> {
  const allow = await ctx.rate.allow(`login:${ip}`);
  if (!allow.allowed) {
    const error: { message: string; type: string; retry_after_seconds?: number } = {
      message: "Too many login attempts",
      type: "rate_limit_error",
    };
    if (allow.retryAfterSeconds !== undefined) error.retry_after_seconds = allow.retryAfterSeconds;
    return { ok: false, status: 429, body: { error } };
  }

  const parsed = LoginRequest.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      body: { error: { message: parsed.error.message, type: "invalid_request_error" } },
    };
  }
  const { email, password } = parsed.data;

  const user = await ctx.users.findByEmail(email);
  // Auth générique : même message pour user inconnu et mauvais password
  // (évite l'enumeration de comptes).
  if (user === null || !user.is_active || !verifyPassword(password, user.password_hash)) {
    await ctx.rate.reportFailure(`login:${ip}`);
    await safeAudit(ctx, null, email, "error");
    return {
      ok: false,
      status: 401,
      body: { error: { message: "Invalid credentials", type: "authentication_error" } },
    };
  }

  await ctx.rate.reportSuccess(`login:${ip}`);
  await safeAudit(ctx, user.id, email, "success");

  const ttl = ctx.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const token = signJwt(ctx.jwtSecret, {
    userId: user.id,
    cabinetId: user.cabinet_id,
    role: user.role,
    ttlSeconds: ttl,
  });

  return {
    ok: true,
    status: 200,
    body: {
      access_token: token,
      token_type: "Bearer",
      expires_in: ttl,
      user: { id: user.id, email: user.email, role: user.role, cabinet_id: user.cabinet_id },
    },
  };
}

async function safeAudit(
  ctx: LoginContext,
  userId: number | null,
  _email: string,
  status: "success" | "error",
): Promise<void> {
  try {
    await ctx.audit.log({
      action_type: "agent_run", // "auth" pas dans l'enum V1 — on log en action_type="agent_run" générique
      user_id: userId,
      routing_decision: "local",
      pii_detected_count: 0,
      tokens_in: null,
      tokens_out: null,
      duration_ms: null,
      status,
    });
  } catch {
    // l'audit ne doit jamais empêcher le login flow
  }
}

/**
 * Helper : construit un ServerAuth depuis un secret JWT.
 * Permet de wire les handlers Plan 27/28 sur l'auth multi-user de Plan 29.
 * NB : la révocation immédiate (user désactivé entre login et expiration)
 * n'est pas implémentée — ajouter une blocklist en V2 si requis.
 */
export function makeJwtBearerAuth(opts: { jwtSecret: string | Buffer }): {
  verifyBearer: (
    token: string | null,
  ) => Promise<{ userId: number; cabinetId: string; isAdmin: boolean; role: Role } | null>;
} {
  return {
    // eslint-disable-next-line @typescript-eslint/require-await
    verifyBearer: async (token) => {
      if (token === null || token.length === 0) return null;
      const r = verifyJwt(opts.jwtSecret, token);
      if (!r.ok) return null;
      return {
        userId: r.payload.sub,
        cabinetId: r.payload.cabinet_id,
        role: r.payload.role,
        isAdmin: r.payload.role === "admin",
      };
    },
  };
}
