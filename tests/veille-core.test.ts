import { describe, expect, it } from "vitest";
import { dedupeKey, deadlineDays, extractJson, inHorizon, normalizePriority, sameEvent, topPicks, validateAiEvents, WATCH_JOBS } from "../src/lib/veille-core";

const today = "2026-11-29";
const ok = (u: string) => u.includes("officiel.fr");
const base = { title: "Avant-première « Les Ombres »", starts_on: "2026-12-05", city: "Paris", sources: [{ title: "Site", url: "https://officiel.fr/ombres" }], priority: 2, scores: { editorial: 4, interview: 4 } };

describe("doublons", () => {
  it("clé stable malgré accents, casse et ponctuation", () => {
    expect(dedupeKey("Festival Les Écrans — 2026", "2026-12-05", "Paris")).toBe(dedupeKey("festival LES ECRANS", "2026-12-05", "paris"));
  });
  it("même événement : titres proches et dates voisines", () => {
    expect(sameEvent({ title: "Avant-première du film Les Ombres", startsOn: "2026-12-05", city: "Paris" }, { title: "Les Ombres — avant-première", startsOn: "2026-12-06", city: "Paris" })).toBe(true);
  });
  it("événements différents : villes ou dates éloignées", () => {
    expect(sameEvent({ title: "Les Ombres", startsOn: "2026-12-05", city: "Paris" }, { title: "Les Ombres", startsOn: "2026-12-05", city: "Lyon" })).toBe(false);
    expect(sameEvent({ title: "Les Ombres", startsOn: "2026-12-05", city: "Paris" }, { title: "Les Ombres", startsOn: "2026-12-20", city: "Paris" })).toBe(false);
    expect(sameEvent({ title: "Nuit de la danse", startsOn: "2026-12-05", city: "Paris" }, { title: "Salon de la photographie", startsOn: "2026-12-05", city: "Paris" })).toBe(false);
  });
});

describe("validation des événements proposés par l'IA", () => {
  const run = (raw: unknown[], horizonDays = 60) => validateAiEvents(raw, { today, horizonDays, sourceOk: ok });
  it("garde un événement daté, sourcé et localisé", () => { expect(run([base]).kept).toHaveLength(1); });
  it("rejette sans source vérifiable (aucune source inventée n'est conservée)", () => {
    const r = run([{ ...base, sources: [{ title: "x", url: "https://invente.example/page" }] }]);
    expect(r.kept).toHaveLength(0); expect(r.rejected[0].reason).toMatch(/source/);
  });
  it("rejette les événements passés et trop lointains", () => {
    expect(run([{ ...base, starts_on: "2026-11-20" }]).rejected[0].reason).toMatch(/passé/);
    expect(run([{ ...base, starts_on: "2027-06-01" }]).rejected[0].reason).toMatch(/horizon/);
    expect(run([{ ...base, starts_on: "2027-06-01" }], 240).kept).toHaveLength(1);
  });
  it("garde un événement multi-jours déjà commencé", () => { expect(run([{ ...base, starts_on: "2026-11-27", ends_on: "2026-12-02" }]).kept).toHaveLength(1); });
  it("rejette les dates invalides et les lieux inconnus", () => {
    expect(run([{ ...base, starts_on: "demain" }]).kept).toHaveLength(0);
    expect(run([{ ...base, city: null, venue: null }]).rejected[0].reason).toMatch(/lieu/);
  });
  it("une personnalité n'est « confirmée » que si une source consultée la mentionne", () => {
    const r = run([{ ...base, people: [{ name: "Jeanne Martin", status: "confirme" }, { name: "Paul Durand", status: "confirme", source_url: "https://officiel.fr/invites" }] }]);
    expect(r.kept[0].people.map((p) => p.status)).toEqual(["probable", "confirme"]);
  });
  it("les champs inconnus restent vides, rien n'est deviné", () => {
    const e = run([base]).kept[0];
    expect(e.price_text).toBeNull(); expect(e.is_free).toBeNull(); expect(e.registration_deadline).toBeNull(); expect(e.people).toEqual([]);
  });
});

describe("cohérence des priorités", () => {
  it("la priorité 1 exige un fort intérêt éditorial et un potentiel de rencontre", () => {
    expect(normalizePriority({ priority: 1, scores: { editorial: 5, importance: 5 }, people: [] }).priority).toBe(2); // célèbre mais sans potentiel de rencontre
    expect(normalizePriority({ priority: 1, scores: { editorial: 5, interview: 4 }, people: [] }).priority).toBe(1);
  });
  it("sans évaluation chiffrée, jamais mieux que 3", () => { expect(normalizePriority({ priority: 1, scores: {}, people: [] }).priority).toBe(3); });
  it("un événement sans intérêt éditorial est rétrogradé", () => { expect(normalizePriority({ priority: 2, scores: { editorial: 1, interview: 0, network: 1 }, people: [] }).priority).toBe(3); });
});

describe("affichage", () => {
  it("horizons", () => {
    expect(inHorizon("2026-11-29", null, "aujourdhui", today)).toBe(true);
    expect(inHorizon("2026-11-30", null, "demain", today)).toBe(true);
    expect(inHorizon("2026-12-10", null, "7j", today)).toBe(false);
    expect(inHorizon("2026-12-06", null, "7j", today)).toBe(true);
    expect(inHorizon("2026-12-20", null, "30j", today)).toBe(true);
    expect(inHorizon("2026-11-20", "2026-11-25", "tout", today)).toBe(false);
  });
  it("« à ne pas manquer » : seulement la priorité 1, sans remplissage", () => {
    const l = [{ priority: 2, startsOn: "2026-12-01", status: "actif" }, { priority: 1, startsOn: "2026-12-03", status: "actif" }, { priority: 1, startsOn: "2026-12-02", status: "annule" }];
    expect(topPicks(l, today)).toHaveLength(1);
    expect(topPicks([], today)).toEqual([]);
    const six = Array.from({ length: 8 }, (_, i) => ({ priority: 1, startsOn: `2026-12-${String(i + 1).padStart(2, "0")}`, status: "actif" }));
    expect(topPicks(six, today)).toHaveLength(5);
  });
  it("délai d'inscription", () => { expect(deadlineDays("2026-12-02", today)).toBe(3); expect(deadlineDays(null, today)).toBeNull(); });
});

describe("recherches planifiées", () => {
  it("couvrent Paris et les 12 villes demandées, sans doublon de clé", () => {
    expect(new Set(WATCH_JOBS.map((j) => j.key)).size).toBe(WATCH_JOBS.length);
    const europe = WATCH_JOBS.filter((j) => j.scope === "europe").map((j) => j.focus).join(" ");
    for (const v of ["Londres", "Berlin", "Bruxelles", "Amsterdam", "Barcelone", "Madrid", "Milan", "Rome", "Cannes", "Genève", "Lisbonne", "Copenhague"]) expect(europe).toContain(v);
    expect(WATCH_JOBS.filter((j) => j.scope === "paris").length).toBeGreaterThanOrEqual(4);
  });
  it("extraction JSON tolérante au texte autour", () => { expect(extractJson('Voici : {"events":[]} fin')).toEqual({ events: [] }); expect(() => extractJson("rien")).toThrow(); });
});
