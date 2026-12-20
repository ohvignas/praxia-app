import * as React from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ChooseStorageResult, RestorePhraseResult } from "../../praxia-bridge.d";
import { storageRefusalMessage } from "../../lib/storage-refusal-copy";

const WORD_COUNT = 24;

function countWords(text: string): number {
  return text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
}

/**
 * Base Praxia présente sur ce Mac sans sa clé (Mac changé, dossier de l'app effacé) : seule la phrase de récupération
 * la rouvre. Jamais de base neuve proposée ici (spec #643 §2.3, P4). SÉCURITÉ : la phrase n'est ni journalisée ni
 * conservée par l'interface au-delà de la saisie.
 */
export function RestoreFromPhraseScreen({
  restore,
  onRestored,
  chooseStorage,
  onStorageChanged,
}: {
  restore: (phrase: string) => Promise<RestorePhraseResult>;
  onRestored: () => void;
  /** Autre dossier de données (mauvais dossier choisi, phrase perdue). Jamais de clé neuve sur une base existante. */
  chooseStorage?: () => Promise<ChooseStorageResult>;
  onStorageChanged?: () => void;
}) {
  const [phrase, setPhrase] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [canRetry, setCanRetry] = React.useState(false);
  const words = countWords(phrase);

  const submit = async () => {
    setBusy(true);
    setError(null);
    setCanRetry(false);
    try {
      const result = await restore(phrase);
      if (result.restored || result.reason === "not_needed") {
        onRestored();
        return;
      }
      setCanRetry(result.reason === "services_failed");
      setError(
        result.reason === "invalid_phrase"
          ? "Cette phrase n'est pas valide. Vérifiez les 24 mots, dans l'ordre."
          : result.reason === "services_failed"
            ? "Votre clé est restaurée, mais les services de Praxia n'ont pas démarré (Touch ID annulé ou moteur indisponible). Réessayez."
            : result.reason === "salt_missing"
              ? "Le fichier praxia.salt est introuvable dans votre dossier de données : la phrase seule ne peut pas rouvrir cette base. Vérifiez que vous avez choisi le bon dossier, ou copiez-y le fichier praxia.salt de votre ancien Mac."
              : "Votre base ne s'est pas ouverte avec cette phrase. Vérifiez les 24 mots et réessayez.",
      );
    } catch {
      setError("La restauration n'a pas abouti. Réessayez ; si le problème persiste, redémarrez Praxia.");
    } finally {
      setBusy(false);
    }
  };

  const pickOtherFolder = async () => {
    if (!chooseStorage) return;
    setBusy(true);
    setError(null);
    setCanRetry(false);
    try {
      const result = await chooseStorage();
      if (result.configured) {
        onStorageChanged?.();
        return;
      }
      if ("code" in result) setError(storageRefusalMessage(result));
    } catch {
      setError("Le dossier n'a pas pu être changé. Réessayez ; si le problème persiste, redémarrez Praxia.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-8 text-foreground">
      <form
        className="w-full max-w-md space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (words === WORD_COUNT && !busy) void submit();
        }}
      >
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold">Restaurer votre base</h1>
          <p className="text-sm text-muted-foreground">
            Une base Praxia existe dans votre dossier de données, mais sa clé n&apos;est pas sur ce Mac. Saisissez votre
            phrase de récupération de 24 mots pour la rouvrir. Vos données restent chiffrées et ne sont pas modifiées.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="restore-phrase">Phrase de récupération</Label>
          <Textarea
            id="restore-phrase"
            rows={4}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={phrase}
            aria-invalid={error !== null}
            onChange={(e) => setPhrase(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {words} / {WORD_COUNT} mots
          </p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {canRetry ? (
            <Button type="button" disabled={busy} onClick={() => void submit()}>
              Réessayer
            </Button>
          ) : (
            <Button type="submit" disabled={busy || words !== WORD_COUNT}>
              {busy ? "Restauration…" : "Restaurer"}
            </Button>
          )}
          {chooseStorage && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void pickOtherFolder()}>
              Choisir un autre dossier de données
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
