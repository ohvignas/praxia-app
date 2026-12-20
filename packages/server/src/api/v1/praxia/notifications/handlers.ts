// Handlers cloche notifications : list (avec génération paresseuse des échéances) / mark read / mark all / report MAJ pack.
import { z } from "zod";
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import type { NotificationDto, NotificationListResponse } from "./types.js";

// Persiste dans la cloche un événement « MAJ base juridique » détecté côté Electron
// main (le serveur ne fait pas ce check lui-même). Endpoint volontairement étroit :
// le renderer ne peut créer QUE ce type `system` au gabarit fixe (seule la version
// est fournie, bornée), pas une notification arbitraire.
const LegalPackUpdateRequest = z.object({ targetVersion: z.string().min(1).max(64) }).strict();

function isSafeNotifId(id: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(id) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(id);
}

function toDto(n: {
  id: string; type: string; severity: string; title: string; body: string;
  action_url: string | null; read_at: string | null; created_at: string;
}): NotificationDto {
  return {
    id: n.id, type: n.type, severity: n.severity, title: n.title, body: n.body,
    action_url: n.action_url, read_at: n.read_at, created_at: n.created_at,
  };
}

export async function handleListNotifications(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<NotificationListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.notifications) return praxiaError(500, "api_error", "Notification store unavailable (encrypted database not mounted)");

  // Génération paresseuse des rappels d'échéance (idempotente). Best-effort :
  // une erreur ici ne doit pas casser la lecture de la cloche.
  try {
    ctx.notifications.generateDeadlineNotifications({ cabinet_id: identity.cabinetId });
  } catch {
    /* la cloche reste lisible même si le scan échéances échoue */
  }

  const data = ctx.notifications.list({ cabinet_id: identity.cabinetId }).map(toDto);
  const unread = ctx.notifications.unreadCount({ cabinet_id: identity.cabinetId });
  return { ok: true, status: 200, body: { data, unread } };
}

export async function handleMarkNotificationRead(
  id: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ read: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeNotifId(id)) return praxiaError(400, "invalid_request_error", "invalid notification id");
  if (!ctx.notifications) return praxiaError(500, "api_error", "Notification store unavailable (encrypted database not mounted)");

  const read = ctx.notifications.markRead({ id, cabinet_id: identity.cabinetId });
  if (!read) return praxiaError(404, "not_found", "Notification introuvable ou déjà lue");
  return { ok: true, status: 200, body: { read: true } };
}

export async function handleMarkAllNotificationsRead(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ read: number }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.notifications) return praxiaError(500, "api_error", "Notification store unavailable (encrypted database not mounted)");

  const read = ctx.notifications.markAllRead({ cabinet_id: identity.cabinetId });
  return { ok: true, status: 200, body: { read } };
}

export async function handleReportLegalPackUpdate(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ created: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = LegalPackUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.notifications) return praxiaError(500, "api_error", "Notification store unavailable (encrypted database not mounted)");

  const made = ctx.notifications.create({
    cabinet_id: identity.cabinetId,
    type: "system",
    severity: "info",
    title: "Base juridique mise à jour",
    body: `La version ${parsed.data.targetVersion} de la base juridique est disponible.`,
    related_entity_type: "legal_pack",
    related_entity_id: parsed.data.targetVersion,
    action_url: "#/library",
    dedup_key: `legal-pack:${parsed.data.targetVersion}`,
  });
  return { ok: true, status: 201, body: { created: made !== null } };
}
