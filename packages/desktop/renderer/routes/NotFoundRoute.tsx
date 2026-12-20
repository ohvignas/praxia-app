import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function NotFoundRoute() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="space-y-4 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">404 : page introuvable</h1>
        <p className="text-sm text-muted-foreground">Cette page n'existe pas.</p>
        <Button asChild>
          <Link to="/dashboard">Retour au tableau de bord</Link>
        </Button>
      </div>
    </div>
  );
}
