// Types auth multi-user (§13.7).
import { z } from "zod";

export const Role = z.enum(["admin", "manager", "lawyer", "readonly"]);
export type Role = z.infer<typeof Role>;

/** Hiérarchie : admin > manager > lawyer > readonly. */
export const ROLE_RANK: Record<Role, number> = {
  readonly: 0,
  lawyer: 1,
  manager: 2,
  admin: 3,
};

export interface UserRecord {
  id: number;
  cabinet_id: string;
  email: string;
  password_hash: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export const LoginRequest = z.object({
  email: z.string().email().toLowerCase(),
  password: z.string().min(1).max(256),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export interface LoginResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  user: {
    id: number;
    email: string;
    role: Role;
    cabinet_id: string;
  };
}

export interface JwtPayload {
  /** subject = user id */
  sub: number;
  cabinet_id: string;
  role: Role;
  /** issued at (seconds since epoch) */
  iat: number;
  /** expires (seconds since epoch) */
  exp: number;
}
