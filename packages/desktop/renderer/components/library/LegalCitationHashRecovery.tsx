import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

const PENDING_LEGAL_HREF_KEY = "praxia.pendingLegalHref";

/**
 * HashRouter utilise `#/…` pour les routes. Un lien `#praxia-legal/…` écrase la route
 * courante et démonte la bibliothèque avant que le clic React ne soit traité.
 * On normalise le hash et on garde la cible en sessionStorage pour la bibliothèque.
 */
export function LegalCitationHashRecovery() {
  const navigate = useNavigate();

  useEffect(() => {
    const recover = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#praxia-legal/")) return;
      try {
        sessionStorage.setItem(PENDING_LEGAL_HREF_KEY, hash);
      } catch {
        /* ignore */
      }
      navigate("/library", { replace: true });
    };

    recover();
    window.addEventListener("hashchange", recover);
    return () => window.removeEventListener("hashchange", recover);
  }, [navigate]);

  return null;
}
