import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import type { PraxiaLinkInfo } from "../../praxia-bridge.d";

export function PraxiaLinkClientBanner() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [info, setInfo] = useState<PraxiaLinkInfo | null>(null);

  useEffect(() => {
    if (!bridge?.link?.getInfo) return;
    let active = true;
    void bridge.link.getInfo().then((data) => {
      if (active) setInfo(data);
    });
    return () => {
      active = false;
    };
  }, [bridge]);

  if (info?.role !== "client" || !info.unlocked || info.connectionStatus !== "connected") {
    return null;
  }

  const hostLabel = info.hostName?.trim() || "l'hôte du cabinet";

  return (
    <div className="flex items-center gap-2 border-b border-border bg-muted px-4 py-1.5 text-xs text-foreground">
      <Link2 size={13} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
      <span>
        Connecté à {hostLabel} · Données sur l&apos;hôte du cabinet
      </span>
    </div>
  );
}
