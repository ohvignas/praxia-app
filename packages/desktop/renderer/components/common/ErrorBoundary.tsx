import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { messageUtilisateur } from "@/lib/api/user-message";

const REPLI = "Cette section n'a pas pu s'afficher. Réessayez ; si le problème persiste, redémarrez l'application.";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional override fallback UI. Defaults to a generic French error message. */
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[ErrorBoundary]", error, info);
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback) return this.props.fallback;
    return (
      <div className="mx-auto max-w-3xl px-6 py-12">
        <EmptyState
          icon={AlertCircle}
          title="Une erreur s'est produite"
          description={messageUtilisateur(this.state.error, REPLI)}
          action={
            <Button type="button" size="sm" onClick={() => this.setState({ hasError: false, error: null })}>
              Réessayer
            </Button>
          }
        />
      </div>
    );
  }
}
