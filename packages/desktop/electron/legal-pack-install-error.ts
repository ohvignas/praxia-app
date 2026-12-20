// Texte montré à l'avocat quand l'installation de la bibliothèque juridique échoue. La cause technique (chemin,
// code système, réponse du dépôt) ne s'affiche jamais : seule exception, le refus d'espace disque, dont les Go
// disent quoi libérer.
const DISK_REFUSAL = /^insufficient_disk:?\s*/;

export function isDiskRefusal(cause: string): boolean {
  return DISK_REFUSAL.test(cause);
}

export function legalPackInstallErrorMessage(cause: string): string {
  if (isDiskRefusal(cause)) {
    return `Espace disque insuffisant — ${cause.replace(DISK_REFUSAL, "")}. Libérez de l'espace puis relancez l'installation.`;
  }
  return "L'installation de la bibliothèque juridique a échoué. Relancez l'installation.";
}
