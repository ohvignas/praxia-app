import { useEffect } from "react";
import { listMailAccounts, syncAccount } from "@/lib/api/mail";
import { emitMailChanged } from "@/lib/mail/mail-events";

// Poller monté dans le Layout : première sync IMMÉDIATE au montage (boîte fraîche
// dès l'ouverture de l'app, sans attendre l'intervalle), puis sync auto toutes les
// `intervalMs` (défaut 5 min) tant que l'app est ouverte. Comptes en needs_reauth
// ignorés (status filtré ; le backend pose ce status sur échec d'auth → ils
// sortent du polling tout seuls, la bannière de reconnexion s'affiche via le
// refresh de la liste comptes).
// setTimeout récursif → backoff dynamique sur erreurs (x1 → x3 l'intervalle).
export function useMailAutoSync(intervalMs = 5 * 60 * 1000): void {
  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let fails = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (): void => {
      if (cancelled) return;
      timer = setTimeout(() => { void tick(); }, intervalMs * (fails + 1));
    };

    const tick = async (): Promise<void> => {
      if (cancelled || inFlight) { schedule(); return; }
      inFlight = true;
      let hadError = false;
      try {
        const { data: accounts } = await listMailAccounts();
        const active = accounts.filter((a) => a.status === "connected");
        for (const a of active) {
          if (cancelled) break;
          try { await syncAccount(a.id); } catch { hadError = true; }
        }
        if (active.length > 0) emitMailChanged();
      } catch {
        hadError = true;
      } finally {
        fails = hadError ? Math.min(fails + 1, 2) : 0;
        inFlight = false;
        schedule();
      }
    };

    void tick();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [intervalMs]);
}
