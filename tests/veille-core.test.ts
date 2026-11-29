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

import { explainParisRecord, nextOccurrence, parseParisRecord } from "../src/lib/veille-feeds";
describe("flux officiel de la Ville de Paris", () => {
  const rec = { title: "Avant-première du film <b>Les Ombres</b>", lead_text: "Projection suivie d'une rencontre avec la réalisatrice.", date_start: "2026-12-05T20:00:00+01:00", date_end: "2026-12-05T22:00:00+01:00",
    address_name: "Cinéma Le Studio", address_city: "Paris", price_type: "payant", price_detail: "8 € / 5 € tarif réduit", url: "https://quefaire.paris.fr/123", tags: "Cinéma;Rencontre" };
  it("retient un événement culturel et le décrit sans rien inventer", () => {
    const e = parseParisRecord(rec, today)!;
    expect(e.title).toBe("Avant-première du film Les Ombres"); expect(e.category).toBe("cinema");
    expect(e.startsOn).toBe("2026-12-05"); expect(e.startsTime).toBe("20:00"); expect(e.isFree).toBe(false); expect(e.priceText).toContain("8 €");
    expect(e.url).toBe("https://quefaire.paris.fr/123"); expect(e.venue).toBe("Cinéma Le Studio");
  });
  it("gratuit, gratuit sous conditions et tarif inconnu sont distingués", () => {
    expect(parseParisRecord({ ...rec, price_type: "gratuit" }, today)!.isFree).toBe(true);
    const cond = parseParisRecord({ ...rec, price_type: "gratuit sous condition" }, today)!; expect(cond.isFree).toBeNull(); expect(cond.accessConditions).toMatch(/conditions/);
    expect(parseParisRecord({ ...rec, price_type: undefined, price_detail: undefined }, today)!.isFree).toBeNull();
  });
  it("une série (pièce, expo) est retenue à sa prochaine date précise d'après ses occurrences", () => {
    const serie = { ...rec, title: "Spectacle de danse", lead_text: "Une création chorégraphique.", tags: "Danse", date_start: "2026-10-01T20:00:00+01:00", date_end: "2027-02-01T22:00:00+01:00",
      occurrences: "2026-10-02T20:00:00+01:00_2026-10-02T22:00:00+01:00;2026-12-03T19:30:00+01:00_2026-12-03T21:30:00+01:00;2026-12-10T19:30:00+01:00_2026-12-10T21:30:00+01:00" };
    const e = parseParisRecord(serie, today)!;
    expect(e.startsOn).toBe("2026-12-03"); expect(e.startsTime).toBe("19:30"); expect(e.endsOn).toBeNull(); expect(e.category).toBe("spectacle");
    expect(nextOccurrence("rien", today, "2027-01-01")).toBeNull();
    expect(nextOccurrence(["2026-12-20T10:00:00", "2026-12-01"], today, "2027-01-01")?.day).toBe("2026-12-01");
  });
  it("écarte cours, ateliers et activités récurrentes ; le titre décide de la catégorie", () => {
    const r = parseParisRecord({ ...rec, title: "Cours de Capoeira Angola", tags: "Danse", lead_text: "Mouvements et musique." }, today);
    expect(r).toBeNull();
    expect(explainParisRecord({ ...rec, title: "Atelier d'écriture", tags: "Littérature" }, today).reason).toMatch(/régulière/);
    const daily = Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}T14:00:00+01:00`).join(";");
    expect(explainParisRecord({ ...rec, title: "Séance de cinéma", tags: "Cinéma", date_start: "2026-10-01T14:00:00+01:00", date_end: "2026-12-30T16:00:00+01:00", occurrences: daily }, today).reason).toMatch(/récurrente|série longue/);
    expect(parseParisRecord({ ...rec, title: "Concert de jazz", tags: "Musique", lead_text: "Une soirée avec projection." }, today)!.category).toBe("musique");
  });
  it("ignore ce qui n'est pas culturel, passé, trop lointain ou trop long", () => {
    expect(parseParisRecord({ ...rec, title: "Vide-grenier du quartier", tags: "Brocante", lead_text: "Bonnes affaires" }, today)).toBeNull();
    expect(parseParisRecord({ ...rec, date_start: "2026-11-01T20:00:00+01:00", date_end: "2026-11-02T22:00:00+01:00" }, today)).toBeNull();
    expect(parseParisRecord({ ...rec, date_start: "2027-03-05T20:00:00+01:00", date_end: "2027-03-05T22:00:00+01:00" }, today)).toBeNull();
    expect(parseParisRecord({ ...rec, title: "Exposition permanente", date_start: "2026-10-01T10:00:00+01:00", date_end: "2027-09-01T10:00:00+01:00", tags: "Exposition" }, today)).toBeNull();
    expect(explainParisRecord({ ...rec, title: "Exposition permanente", date_start: "2026-10-01T10:00:00+01:00", date_end: "2027-09-01T10:00:00+01:00", tags: "Exposition" }, today).reason).toMatch(/série longue/);
    expect(parseParisRecord({ title: "x" }, today)).toBeNull();
  });
});
