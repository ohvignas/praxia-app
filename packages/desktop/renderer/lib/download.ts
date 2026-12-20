/** Déclenche l'enregistrement d'un fichier généré dans le navigateur (aucun envoi réseau). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Laisse le navigateur démarrer le téléchargement avant de libérer l'adresse.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
