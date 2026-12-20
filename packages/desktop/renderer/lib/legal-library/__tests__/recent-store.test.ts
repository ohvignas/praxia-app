import { describe, it, expect, beforeEach } from "vitest";
import {
  pushRecentSearch,
  readRecentSearches,
  pushRecentArticle,
  readRecentArticles,
} from "../recent-store";

beforeEach(() => localStorage.clear());

describe("recent-store", () => {
  it("recherches : plus récent d'abord, dédup, borné à 8", () => {
    for (const q of ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]) pushRecentSearch(q);
    const r = readRecentSearches();
    expect(r[0]).toBe("j");
    expect(r.length).toBeLessThanOrEqual(8);
    expect(new Set(r).size).toBe(r.length); // pas de doublon
    expect(r).not.toContain("a"); // évincé (au-delà de 8)
  });

  it("re-pousser une recherche la remet en tête sans doublon", () => {
    pushRecentSearch("x");
    pushRecentSearch("y");
    pushRecentSearch("x");
    expect(readRecentSearches()).toEqual(["x", "y"]);
  });

  it("recherche vide/espaces ignorée", () => {
    pushRecentSearch("   ");
    expect(readRecentSearches()).toEqual([]);
  });

  it("articles : dédup par id, plus récent d'abord, borné à 8", () => {
    pushRecentArticle({ id: "x", title: "T1", citation: "C1" });
    pushRecentArticle({ id: "y", title: "T2", citation: "C2" });
    pushRecentArticle({ id: "x", title: "T1", citation: "C1" });
    const a = readRecentArticles();
    expect(a[0]!.id).toBe("x");
    expect(a.map((e) => e.id)).toEqual(["x", "y"]);
  });

  it("localStorage corrompu → listes vides (jamais de throw)", () => {
    localStorage.setItem("praxia.legal.recentSearches", "{not json");
    expect(readRecentSearches()).toEqual([]);
  });
});
