export { hashPassword, verifyPassword } from "./password.js";
export {
  DEFAULT_TTL_SECONDS,
  signJwt,
  verifyJwt,
  type SignJwtInput,
  type VerifyResult,
} from "./jwt.js";
export { RbacError, assertRole, hasRole } from "./rbac.js";
export {
  handleLogin,
  makeJwtBearerAuth,
  type LoginContext,
  type LoginOutcome,
  type RateLimiter,
  type UserStore,
} from "./login.js";
export {
  InMemoryRateLimiter,
  type InMemoryRateLimiterOptions,
} from "./rate-limiter.js";
export {
  LoginRequest,
  ROLE_RANK,
  Role,
  type JwtPayload,
  type LoginResponse,
  type UserRecord,
} from "./types.js";
export * as Totp from "./totp/index.js";
