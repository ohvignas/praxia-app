import { describe, it, expect, afterEach, vi } from "vitest";
import { ApiError } from "../client";
import { describeLegalSearchError } from "../legal-errors";

afterEach(() => vi.restoreAllMocks());

describe("describeLegalSearchError : une panne ne se lit jamais comme « aucun résultat »", () => {
  it("pas de réseau (poste hors ligne) : le service local répond 503", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(describeLegalSearchError(new ApiError(503, "503", "La bibliothèque juridique en ligne est injoignable pour le moment."))).toEqual({
      message: "Recherche non effectuée : ce poste n'est pas connecté à internet. Rétablissez la connexion, puis réessayez.",
      retryable: true,
    });
  });

  it("bibliothèque installée sur ce poste : une panne ne parle pas d'internet, même poste hors ligne", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const view = describeLegalSearchError(new ApiError(500, "500"), { source: "local" });
    expect(view.message).not.toContain("internet");
    expect(view).toEqual({
      message: "Recherche non effectuée : la bibliothèque juridique installée sur ce poste n'a pas pu être lue. Réessayez dans un instant.",
      retryable: true,
    });
  });

  it("offre gratuite : la phrase du serveur, sans Réessayer, avec le lien vers l'abonnement", () => {
    expect(describeLegalSearchError(new ApiError(403, "403", "Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.", undefined, "legal_library_plan_free"))).toEqual({
      message: "Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.",
      retryable: false,
      subscribe: true,
    });
    // Un autre refus 403 ne propose pas l'abonnement.
    const refused = "La bibliothèque juridique en ligne a refusé l'accès : vérifiez la licence de ce poste dans votre compte Praxia.";
    expect(describeLegalSearchError(new ApiError(403, "403", refused))).toEqual({ message: refused, retryable: false });
  });

  it("service local muet", () => {
    expect(describeLegalSearchError(new TypeError("Failed to fetch"))).toEqual({
      message:
        "Recherche non effectuée : le service de Praxia ne répond pas sur ce poste. Réessayez dans un instant ; si le problème persiste, redémarrez l'application.",
      retryable: true,
    });
  });

  it("service indisponible (5xx), avec ou sans message du serveur", () => {
    expect(describeLegalSearchError(new ApiError(503, "503 Service Unavailable for /v1/legal-library/FR/search"))).toEqual({
      message: "Recherche non effectuée : la bibliothèque juridique est momentanément indisponible. Réessayez dans quelques instants.",
      retryable: true,
    });
    const served = "La bibliothèque juridique en ligne est injoignable pour le moment. Vérifiez votre connexion et réessayez.";
    expect(describeLegalSearchError(new ApiError(503, "503", served))).toEqual({ message: served, retryable: true });
  });

  it("accès refusé (licence) : pas de bouton Réessayer", () => {
    const licence = "La bibliothèque juridique en ligne a refusé l'accès : vérifiez la licence de ce poste dans votre compte Praxia.";
    expect(describeLegalSearchError(new ApiError(403, "403", licence))).toEqual({ message: licence, retryable: false });
    expect(describeLegalSearchError(new ApiError(403, "403", "permission_error"))).toEqual({
      message:
        "Recherche non effectuée : l'accès à la bibliothèque juridique en ligne a été refusé. Vérifiez la licence de ce poste dans votre compte Praxia.",
      retryable: false,
    });
  });

  it("trop de recherches (429) : le délai annoncé est donné", () => {
    expect(describeLegalSearchError(new ApiError(429, "429", undefined, 45))).toEqual({
      message: "Recherche non effectuée : trop de recherches en peu de temps. Réessayez dans 45 secondes.",
      retryable: true,
    });
    expect(describeLegalSearchError(new ApiError(429, "429", undefined, 1)).message).toBe(
      "Recherche non effectuée : trop de recherches en peu de temps. Réessayez dans 1 seconde.",
    );
    expect(describeLegalSearchError(new ApiError(429, "429")).message).toBe(
      // Sans délai annoncé par le serveur, aucun chiffre inventé.
      "Recherche non effectuée : trop de recherches en peu de temps. Réessayez dans un instant.",
    );
  });

  it("délai dépassé", () => {
    expect(describeLegalSearchError(new DOMException("signal timed out", "TimeoutError"))).toEqual({
      message: "Recherche non effectuée : la bibliothèque juridique n'a pas répondu à temps. Réessayez dans un instant.",
      retryable: true,
    });
  });

  it("requête refusée par l'app avant l'envoi (nom propre, numéro de dossier) : le motif du serveur, sans Réessayer", () => {
    const rg =
      "Cette recherche n'a pas été envoyée : elle contient un numéro de répertoire général (RG), qui identifie l'affaire d'un client et aucune décision publiée.";
    expect(describeLegalSearchError(new ApiError(400, "400", rg))).toEqual({ message: rg, retryable: false });
    expect(describeLegalSearchError(new ApiError(400, "400"))).toEqual({
      message: "Recherche non effectuée : la demande n'a pas été acceptée. Reformulez-la.",
      retryable: false,
    });
  });

  it("recherche trop longue : le motif du serveur (avec son nombre), pas « contient un nom »", () => {
    const msg = "Cette recherche est trop longue pour la bibliothèque en ligne (500 caractères par question au plus). Raccourcissez-la.";
    expect(describeLegalSearchError(new ApiError(400, "400", msg))).toEqual({ message: msg, retryable: false });
  });

  it("bibliothèque de la juridiction absente du poste (404) : le dire, sans Réessayer", () => {
    expect(describeLegalSearchError(new ApiError(404, "404", "legal pack not installed"))).toEqual({
      message:
        "Recherche non effectuée : la bibliothèque juridique de cette juridiction n'est pas disponible sur ce poste. Vérifiez-la dans Réglages › Bibliothèque légale.",
      retryable: false,
    });
  });

  it("session expirée (401)", () => {
    expect(describeLegalSearchError(new ApiError(401, "401", "Invalid or missing Bearer token"))).toEqual({
      message: "Recherche non effectuée : la session de Praxia a expiré sur ce poste. Fermez puis rouvrez l'application.",
      retryable: false,
    });
  });

  it("erreur inattendue : jamais un silence", () => {
    expect(describeLegalSearchError(new Error("boom"))).toEqual({
      message: "Recherche non effectuée : une erreur inattendue s'est produite. Réessayez.",
      retryable: true,
    });
  });
});
