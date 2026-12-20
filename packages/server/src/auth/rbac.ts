// RBAC : vérifie qu'un user a au moins le rôle requis.
//
// Hiérarchie (ROLE_RANK) : admin > manager > lawyer > readonly.
// Un endpoint qui exige `manager` accepte admin et manager, refuse lawyer/readonly.
import { ROLE_RANK, type Role } from "./types.js";

export function hasRole(userRole: Role, required: Role): boolean {
  return ROLE_RANK[userRole] >= ROLE_RANK[required];
}

export function assertRole(userRole: Role, required: Role): void {
  if (!hasRole(userRole, required)) {
    throw new RbacError(`requires role >= ${required}, user has ${userRole}`);
  }
}

export class RbacError extends Error {
  constructor(message: string) {
    super(`[rbac] ${message}`);
    this.name = "RbacError";
  }
}
