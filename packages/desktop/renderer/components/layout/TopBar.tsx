import type { ReactNode } from "react";
import { Search, Bell, ChevronRight, Sparkles, Settings, UserRound } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/assets/brand/BrandLogo";
import { PerformanceHealthBadge } from "@/components/perf/PerformanceHealthBadge";
import { useCommandPalette } from "@/components/command-palette/CommandPaletteProvider";
import { useProfile } from "@/hooks/useProfile";
import { useAccountIdentity } from "@/hooks/useAccountIdentity";
import { HeaderPopover } from "./HeaderPopover";
import { DownloadIndicator } from "./DownloadIndicator";
import { useNotifications } from "./useNotifications";
import { NotificationsPanel } from "./NotificationsPanel";

/** Up to two initials from a display name; null when there is nothing usable. */
function initialsFrom(name: string | undefined | null): string | null {
  const tokens = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens
    .slice(0, 2)
    .map((t) => t[0]!.toUpperCase())
    .join("");
}

export function TopBar({ breadcrumb }: { breadcrumb?: ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const palette = useCommandPalette();
  const profile = useProfile();
  const account = useAccountIdentity();
  const notifications = useNotifications();

  // Real identity — never the old hardcoded "HV" / "Cabinet Praxia".
  // Name = the avocat's stored display name; email = the rattached portal account.
  const displayName = profile.data?.display_name?.trim() || null;
  const accountEmail = account.identity?.email?.trim() || null;
  const initials = initialsFrom(displayName) ?? (accountEmail ? accountEmail[0]!.toUpperCase() : null);
  // Sub-line: the portal account email when rattached, else an honest "local session".
  const accountLine = accountEmail ?? "Session locale";

  return (
    <header className="drag-region flex h-12 shrink-0 items-center justify-between border-b border-border bg-card px-4">
      <div className="flex items-center gap-3">
        <div className="ml-[72px] flex items-center">
          <BrandLogo className="h-6" />
        </div>
        {breadcrumb && (
          <nav className="ml-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <ChevronRight size={12} strokeWidth={1.5} />
            {breadcrumb}
          </nav>
        )}
      </div>
      <div className="no-drag flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Ouvrir la recherche universelle"
          onClick={palette.open}
          className="text-muted-foreground"
        >
          <Search size={13} strokeWidth={1.5} />
          <span>Rechercher…</span>
          <kbd className="ml-2 inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground">
            ⌘K
          </kbd>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-tour-id="assistant"
          onClick={() => navigate("/assistant", { replace: pathname === "/assistant" })}
          className="text-muted-foreground"
        >
          <Sparkles size={13} strokeWidth={1.5} />
          <span>Demander à Praxia</span>
        </Button>
        <DownloadIndicator />
        <PerformanceHealthBadge />
        <HeaderPopover
          label="Notifications"
          widthClassName="w-80"
          trigger={() => (
            <span className="relative inline-flex">
              <Bell size={15} strokeWidth={1.5} />
              {notifications.unread > 0 && (
                <span
                  aria-label={`${notifications.unread} notification(s) non lue(s)`}
                  className="absolute -right-1.5 -top-1.5 grid h-[16px] min-w-[16px] place-items-center rounded-full bg-destructive px-0.5 text-[11px] font-semibold leading-none text-destructive-foreground"
                >
                  {notifications.unread > 9 ? "9+" : notifications.unread}
                </span>
              )}
            </span>
          )}
        >
          <NotificationsPanel
            items={notifications.items}
            unread={notifications.unread}
            onMarkRead={notifications.markRead}
            onMarkAllRead={notifications.markAllRead}
          />
        </HeaderPopover>
        <HeaderPopover
          label="Profil"
          triggerClassName="grid size-8 place-items-center rounded-full bg-primary text-[11px] font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          trigger={() => (initials ? <span>{initials}</span> : <UserRound size={15} strokeWidth={1.5} />)}
        >
          <div className="px-4 py-3 border-b border-border">
            {displayName ? (
              <p className="text-[13px] font-medium text-foreground">{displayName}</p>
            ) : (
              <Link
                to="/settings/profile"
                className="text-[13px] font-medium text-foreground underline underline-offset-2"
              >
                Compléter mon profil
              </Link>
            )}
            <p className="text-[12px] text-muted-foreground">{accountLine}</p>
          </div>
          <Link
            to="/settings/profile"
            className="flex items-center gap-2 px-4 py-2.5 text-[13px] text-foreground hover:bg-muted"
          >
            <Settings size={14} strokeWidth={1.5} /> Réglages
          </Link>
        </HeaderPopover>
      </div>
    </header>
  );
}
