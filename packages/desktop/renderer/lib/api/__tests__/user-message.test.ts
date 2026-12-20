import { describe, it, expect } from "vitest";
import { ApiError } from "../client";
import { delaiEnClair, messageUtilisateur } from "../user-message";

const TECHNIQUE = /pnpm|backend|fetch|\/v1|Internal Server Error|HTTP|\b[45]\d\d\b|_/i;

describe("messageUtilisateur", () => {
  it("service local muet (« Failed to fetch ») : phrase claire, sans jargon", () => {
    const msg = messageUtilisateur(new TypeError("Failed to fetch"));
    expect(msg).toBe("Le service de Praxia ne répond pas sur ce poste. Réessayez dans un instant ; si le problème persiste, redémarrez l'application.");
  });

  it("erreur serveur sans message : jamais « 500 Internal Server Error for /v1/… »", () => {
    const msg = messageUtilisateur(new ApiError(500, "500 Internal Server Error for /v1/cases"));
    expect(msg).toBe("Praxia a rencontré un problème. Réessayez dans un instant.");
    expect(msg).not.toMatch(TECHNIQUE);
  });

  it("garde le message du serveur quand c'est une phrase en français", () => {
    const msg = messageUtilisateur(new ApiError(404, "404 Not Found for /v1/clients/x", "Client introuvable."));
    expect(msg).toBe("Client introuvable.");
  });

  it("écarte un message serveur technique (anglais, identifiant) au profit d'une phrase claire", () => {
    expect(messageUtilisateur(new ApiError(404, "404", "case not found"))).toBe("Élément introuvable : il a peut-être été supprimé.");
    expect(messageUtilisateur(new ApiError(400, "400", "invalid_request"))).toBe("L'opération n'a pas abouti. Réessayez.");
    expect(messageUtilisateur(new ApiError(401, "401", "Invalid or missing Bearer token"))).toBe(
      "La session de Praxia a expiré sur ce poste. Fermez puis rouvrez l'application.",
    );
  });

  it("trop de demandes : donne le délai quand le serveur l'annonce", () => {
    expect(messageUtilisateur(new ApiError(429, "429", undefined, 30))).toBe("Trop de demandes en peu de temps. Réessayez dans 30 secondes.");
    expect(messageUtilisateur(new ApiError(429, "429"))).toBe("Trop de demandes en peu de temps. Réessayez dans un instant.");
  });

  it("délai dépassé", () => {
    expect(messageUtilisateur(new DOMException("signal timed out", "TimeoutError"))).toBe("Le délai de réponse est dépassé. Réessayez.");
  });

  it("repli fourni par l'écran quand rien de lisible n'est disponible", () => {
    expect(messageUtilisateur(new Error("Unexpected token < in JSON"), "Le dossier n'a pas pu être enregistré.")).toBe(
      "Le dossier n'a pas pu être enregistré.",
    );
    expect(messageUtilisateur("boom")).toBe("L'opération n'a pas abouti. Réessayez.");
  });

  it("un message serveur en anglais entre parenthèses ne passe pas", () => {
    expect(messageUtilisateur(new ApiError(503, "503", "Agent store unavailable (encrypted database not mounted)"))).toBe(
      "Praxia a rencontré un problème. Réessayez dans un instant.",
    );
  });

  it("une phrase française qui contient un nombre à trois chiffres passe (ce n'est pas un code HTTP)", () => {
    const msg = "Cette recherche est trop longue pour la bibliothèque en ligne (500 caractères par question au plus). Raccourcissez-la.";
    expect(messageUtilisateur(new ApiError(400, "400", msg))).toBe(msg);
  });

  it("une erreur de programmation n'est pas prise pour un service muet", () => {
    expect(messageUtilisateur(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(
      "L'opération n'a pas abouti. Réessayez.",
    );
  });

  it("une annulation voulue n'est pas annoncée comme un délai dépassé", () => {
    expect(messageUtilisateur(new DOMException("The user aborted a request.", "AbortError"))).toBe("L'opération n'a pas abouti. Réessayez.");
  });

  it("une erreur applicative déjà rédigée en français passe telle quelle", () => {
    expect(messageUtilisateur(new Error("Le fichier dépasse la taille autorisée."))).toBe("Le fichier dépasse la taille autorisée.");
  });

  it("refus du processus principal : la phrase sans l'enveloppe IPC, ou le repli si elle est technique", () => {
    const ipc = (inner: string) => new Error(`Error invoking remote method 'praxia:online-providers:set-key': ${inner}`);
    expect(messageUtilisateur(ipc("Error: Clé refusée par le fournisseur."))).toBe("Clé refusée par le fournisseur.");
    expect(messageUtilisateur(ipc("TypeError: Le réglage est refusé."))).toBe("Le réglage est refusé.");
    expect(messageUtilisateur(ipc("Error: Ollama pull failed with HTTP 500"), "Repli.")).toBe("Repli.");
    expect(messageUtilisateur(ipc("Error: Le modèle de la liste est introuvable."), "Repli.")).not.toMatch(/invoking/);
  });
});

describe("delaiEnClair", () => {
  it("dit un délai en secondes, minutes ou heures, au singulier comme au pluriel", () => {
    expect(delaiEnClair(1)).toBe("1 seconde");
    expect(delaiEnClair(30)).toBe("30 secondes");
    expect(delaiEnClair(60)).toBe("une minute");
    expect(delaiEnClair(90)).toBe("2 minutes");
    expect(delaiEnClair(3600)).toBe("une heure");
    expect(delaiEnClair(5400)).toBe("2 heures");
    expect(delaiEnClair(86400)).toBe("24 heures");
  });
});
