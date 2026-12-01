import { describe, expect, it } from "vitest";
import { dedupeKey, deadlineDays, inHorizon, rankEvent, sameEvent, sectionOf, topPicks } from "../src/lib/veille-core";

const today = "2026-12-01";
const ev = (o: Partial<Parameters<typeof rankEvent>[0]> = {}) => ({ scope: "paris" as const, isFree: true, category: "cinema", startsOn: "2026-12-05", endsOn: null, status: "actif", favorite: false, priority: null, editorialInterest: null, accreditationStatus: null, country: "France", websiteUrl: "https://x.fr", ...o });

describe("sections", () => {
  it("Paris gratuit = 1, Paris payant = 2, Europe gratuit = 3, Europe payant = 4", () => {
    expect(sectionOf({ scope: "paris", isFree: true })).toBe(1);
    expect(sectionOf({ scope: "paris", isFree: false })).toBe(2);
    expect(sectionOf({ scope: "europe", isFree: true })).toBe(3);
    expect(sectionOf({ scope: "europe", isFree: false })).toBe(4);
  });
  it("un tarif inconnu n'est jamais présumé gratuit", () => { expect(sectionOf({ scope: "paris", isFree: null })).toBe(2); expect(sectionOf({ scope: "europe", isFree: null })).toBe(4); });
});

describe("doublons", () => {
  it("clé stable malgré accents, casse et ponctuation", () => { expect(dedupeKey("Festival Les Écrans — 2026", "2026-12-05", "Paris")).toBe(dedupeKey("festival LES ECRANS", "2026-12-05", "paris")); });
  it("même événement : titres proches et dates voisines", () => { expect(sameEvent({ title: "Avant-première du film Les Ombres", startsOn: "2026-12-05", city: "Paris" }, { title: "Les Ombres — avant-première", startsOn: "2026-12-06", city: "Paris" })).toBe(true); });
  it("événements différents : villes ou dates éloignées", () => {
    expect(sameEvent({ title: "Les Ombres", startsOn: "2026-12-05", city: "Paris" }, { title: "Les Ombres", startsOn: "2026-12-05", city: "Lyon" })).toBe(false);
    expect(sameEvent({ title: "Les Ombres", startsOn: "2026-12-05", city: "Paris" }, { title: "Les Ombres", startsOn: "2026-12-20", city: "Paris" })).toBe(false);
  });
});

describe("à ne pas manquer", () => {
  it("classe par règles factuelles et explique chaque choix", () => {
    const r = rankEvent(ev({ accreditationStatus: "ouvert", editorialInterest: "x" }), today);
    expect(r.reasons).toEqual(expect.arrayContaining(["à Paris / Île-de-France", "gratuit", "accréditation presse ouverte"]));
  });
  it("au plus 5, jamais d'événement annulé, passé ou lointain", () => {
    const list = Array.from({ length: 8 }, (_, i) => ev({ startsOn: `2026-12-${String(5 + i).padStart(2, "0")}` }));
    expect(topPicks(list, today)).toHaveLength(5);
    expect(topPicks([ev({ status: "annule" }), ev({ startsOn: "2026-11-01" }), ev({ startsOn: "2027-06-01" })], today)).toHaveLength(0);
  });
  it("Paris gratuit passe devant Europe payant", () => {
    const p = topPicks([ev({ scope: "europe", isFree: false, country: "Espagne" }), ev()], today);
    expect(p[0].scope).toBe("paris");
  });
});

describe("dates", () => {
  it("échéance", () => { expect(deadlineDays("2026-12-10", today)).toBe(9); expect(deadlineDays(null, today)).toBeNull(); });
  it("horizons", () => { expect(inHorizon("2026-12-02", null, "7j", today)).toBe(true); expect(inHorizon("2026-11-20", "2026-11-25", "tout", today)).toBe(false); });
});
