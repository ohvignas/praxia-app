import type { AvatarTone } from "@/components/common/Avatar";

export function clientInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function clientAvatarTone(name: string): AvatarTone {
  const n = name.charCodeAt(0) ?? 0;
  const tones: AvatarTone[] = ["primary", "blue", "emerald", "amber", "rose"];
  return tones[n % tones.length] ?? "primary";
}

export function clientKindLabel(kind: "person" | "company"): string {
  return kind === "company" ? "Personne morale" : "Personne physique";
}

export function formatClientCity(client: {
  city: string | null;
  postal_code: string | null;
}): string | null {
  const parts = [client.postal_code, client.city].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : null;
}
