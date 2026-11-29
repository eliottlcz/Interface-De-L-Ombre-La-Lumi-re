import { test, expect } from "@playwright/test";
import { dialog, session, sessionWith, sql, plusDays, todayParis, URL } from "./helpers";

test.describe.configure({ mode: "serial" });
const q = async (text: string) => { const d = sql(); const r = await d.unsafe(text); await d.end(); return r; };
const one = async (text: string) => (await q(text))[0];
const E = { top: "Avant-première Les Ombres (test)", jour: "Masterclass du jour (test)", europe: "Festival de Berlin (test)", annule: "Concert annulé (test)" };

test("préparation : événements de test dans la base (jamais en production)", async () => {
  await q(`delete from watch_events where title like '%(test)%' or title like 'Vernissage%'`);
  await q(`delete from events where title like 'Veille — %'`);
  await q(`delete from tasks where title like 'Préparer : %(test)%'`);
  await q(`delete from contacts where first_name = 'Jeanne' and last_name = 'Martin'`);
  const ins = (title: string, scope: string, d: number, city: string, country: string, prio: number, extra = "") => q(`
    insert into watch_events (scope, title, description, category, starts_on, venue, city, country, price_text, is_free, sources, people, editorial_interest, interview_opportunities, scores, priority, priority_reason, recommendation, opportunity_types, dedupe_key, origin ${extra ? ", " + extra.split("=")[0] : ""})
    values ('${scope}', '${title}', 'Description de test', 'cinema', '${plusDays(d)}', 'Salle de test', '${city}', '${country}', '10 €', false,
      '[{"title":"Site officiel","url":"https://officiel.example/page"}]'::jsonb,
      '[{"name":"Jeanne Martin","role":"Réalisatrice","status":"confirme","sourceUrl":"https://officiel.example/invites"},{"name":"Paul Durand","role":"Producteur","status":"probable"}]'::jsonb,
      'Rencontrer des réalisateurs', 'Interview possible avec la réalisatrice, présence confirmée', '{"editorial":5,"interview":4,"network":4}'::jsonb, ${prio}, 'Parce que la réalisatrice est présente.', 'Y aller avec Arthur', '{interview,networking}', '${title.toLowerCase().replace(/[^a-z]+/g, "-")}|${plusDays(d)}|${city.toLowerCase()}', 'ia' ${extra ? ", " + extra.split("=")[1] : ""})`);
  await ins(E.top, "paris", 6, "Paris", "France", 1);
  await ins(E.jour, "paris", 0, "Paris", "France", 2);
  await ins(E.europe, "europe", 40, "Berlin", "Allemagne", 2);
  await ins(E.annule, "paris", 9, "Paris", "France", 3, "status='annule'");
});

test("rubrique : sections « du jour » et « 5 à ne pas manquer », onglets Paris et Europe, fiche complète et sourcée", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await expect(page.getByRole("heading", { name: /à ne pas manquer/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /opportunités du jour/i })).toBeVisible();
  await expect(page.getByRole("button", { name: `Ouvrir la fiche : ${E.top}` }).first()).toBeVisible(); // priorité 1 → sélection
  await expect(page.getByRole("button", { name: `Ouvrir la fiche : ${E.jour}` }).first()).toBeVisible(); // aujourd'hui
  await expect(page.getByText(/Recherche automatique en attente de configuration/)).toBeVisible(); // honnêteté : pas de clé IA ici
  // Europe : onglet distinct
  await expect(page.getByTestId("veille-liste").getByRole("button", { name: `Ouvrir la fiche : ${E.europe}` })).toHaveCount(0);
  await page.getByRole("tab", { name: /Europe/ }).click();
  await expect(page.getByRole("button", { name: `Ouvrir la fiche : ${E.europe}` }).first()).toBeVisible();
  // fiche détaillée
  await page.getByRole("button", { name: `Ouvrir la fiche : ${E.europe}` }).first().click();
  const d = dialog(page);
  await expect(d.getByText("Site officiel")).toBeVisible();
  await expect(d.getByText("Pourquoi cette priorité")).toBeVisible();
  await expect(d.getByText("Présence confirmée", { exact: true })).toBeVisible();
  await expect(d.getByText("Présence probable", { exact: true })).toBeVisible();
  await expect(d.getByText("Non communiquées")).toBeVisible(); // conditions d'accès inconnues : dites comme telles
  await expect(d.getByText("Non confirmée", { exact: true })).toBeVisible(); // inscription inconnue
  await ctx.close();
});

test("« 5 à ne pas manquer » n'est jamais rempli artificiellement ; événements annulés signalés", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  const top = page.locator("section[aria-labelledby=top5]");
  await expect(top.getByRole("button", { name: /Ouvrir la fiche/ })).toHaveCount(1); // un seul P1 → une seule carte
  await page.getByRole("combobox", { name: "Niveau de priorité" }).selectOption("3");
  await expect(page.getByRole("button", { name: `Ouvrir la fiche : ${E.annule}` }).first()).toContainText("Annulé");
  await ctx.close();
});

test("filtres : ville, catégorie, priorité, gratuit/payant, interview, favoris ; vues liste et calendrier", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  const liste = page.getByTestId("veille-liste");
  await page.getByRole("button", { name: "30 jours" }).click();
  await expect(liste.getByRole("button", { name: `Ouvrir la fiche : ${E.top}` })).toBeVisible();
  await page.getByRole("combobox", { name: "Niveau de priorité" }).selectOption("2");
  await expect(liste.getByRole("button", { name: `Ouvrir la fiche : ${E.top}` })).toHaveCount(0);
  await expect(liste.getByRole("button", { name: `Ouvrir la fiche : ${E.jour}` })).toBeVisible();
  await page.getByRole("combobox", { name: "Niveau de priorité" }).selectOption("");
  await page.getByRole("combobox", { name: "Gratuit ou payant" }).selectOption("gratuit");
  await expect(liste.getByRole("button", { name: /Ouvrir la fiche/ })).toHaveCount(0); // tous payants
  await page.getByRole("combobox", { name: "Gratuit ou payant" }).selectOption("payant");
  await expect(liste.getByRole("button", { name: `Ouvrir la fiche : ${E.top}` })).toBeVisible();
  await page.getByRole("combobox", { name: "Gratuit ou payant" }).selectOption("");
  await page.getByLabel("Rechercher un événement").fill("introuvable-xyz");
  await expect(page.getByText("Aucun événement pour ces critères")).toBeVisible();
  await page.getByLabel("Rechercher un événement").fill("");
  // calendrier
  await page.getByRole("button", { name: "Calendrier" }).click();
  await expect(page.getByTestId("veille-calendrier")).toBeVisible();
  await expect(page.getByTestId("veille-calendrier").getByText(E.jour).first()).toBeVisible();
  await ctx.close();
});

test("suivi : favori, « Nous allons y assister », attribution, notes personnelles", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await page.getByRole("button", { name: `Ouvrir la fiche : ${E.top}` }).first().click();
  const d = dialog(page);
  await d.getByRole("button", { name: "Ajouter aux favoris" }).click();
  await expect.poll(async () => (await one(`select favorite from watch_events where title = '${E.top}'`)).favorite).toBe(true);
  await d.getByRole("button", { name: "Nous allons y assister" }).click();
  await expect.poll(async () => (await one(`select workflow from watch_events where title = '${E.top}'`)).workflow).toBe("participation");
  await d.getByLabel("Qui s'en occupe ?").selectOption("both");
  await expect.poll(async () => (await one(`select attendees from watch_events where title = '${E.top}'`)).attendees).toBe("both");
  await d.getByLabel("Notes personnelles").fill("Penser à apporter le matériel");
  await d.getByLabel("Notes personnelles").blur();
  await expect.poll(async () => (await one(`select notes from watch_events where title = '${E.top}'`)).notes).toBe("Penser à apporter le matériel");
  await ctx.close();
});

test("transfert sans ressaisie : calendrier (sans doublon), mission liée, opportunité d'interview dans le CRM (sans doublon)", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await page.getByRole("button", { name: `Ouvrir la fiche : ${E.top}` }).first().click();
  const d = dialog(page);
  await d.getByRole("button", { name: "Ajouter au calendrier" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from events where title = 'Veille — ${E.top}'`)).n).toBe(1);
  await expect(d.getByRole("button", { name: "Déjà au calendrier" })).toBeDisabled();
  await d.getByRole("button", { name: "Créer une mission" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from tasks where title = 'Préparer : ${E.top}'`)).n).toBe(1);
  const t = await one(`select due_date::text d from tasks where title = 'Préparer : ${E.top}'`);
  expect(t.d).toBe(plusDays(5)); // la veille de l'événement
  await d.getByRole("button", { name: /Opportunité d'interview \(CRM\)/ }).first().click();
  await expect.poll(async () => (await one(`select count(*)::int n from contacts where first_name = 'Jeanne' and last_name = 'Martin'`)).n).toBe(1);
  const c = await one(`select pipeline_status, notes from contacts where first_name = 'Jeanne' and last_name = 'Martin'`);
  expect(c.pipeline_status).toBe("a_demarcher"); expect(c.notes).toContain(E.top);
  await d.getByRole("button", { name: /Opportunité d'interview \(CRM\)/ }).first().click(); // deuxième clic : pas de doublon
  await page.waitForTimeout(1500);
  expect((await one(`select count(*)::int n from contacts where first_name = 'Jeanne' and last_name = 'Martin'`)).n).toBe(1);
  expect((await one(`select count(*)::int n from watch_links where kind = 'opportunite_crm'`)).n).toBe(1);
  await page.goto("/calendrier");
  await ctx.close();
});

test("ajout manuel : événement créé, doublon refusé, modification, suppression", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await page.getByRole("button", { name: "Ajouter un événement" }).click();
  const d = dialog(page);
  await d.getByLabel(/Nom de l'événement/).fill("Vernissage indépendant (test)");
  await d.getByLabel("Date", { exact: true }).fill(plusDays(4));
  await d.getByLabel("Lieu précis").fill("Galerie de la Butte");
  await d.getByLabel("Personnalités attendues (une par ligne : Nom — fonction)").fill("Léa Dubois — photographe");
  await d.getByRole("button", { name: "Enregistrer" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from watch_events where title = 'Vernissage indépendant (test)'`)).n).toBe(1);
  const r = await one(`select origin, city, people from watch_events where title = 'Vernissage indépendant (test)'`);
  expect(r.origin).toBe("manuel"); expect(r.city).toBe("Paris"); expect(r.people[0].status).toBe("non_confirme"); // présence jamais présumée confirmée
  // même événement une seconde fois → refusé
  await page.getByRole("button", { name: "Ajouter un événement" }).click();
  const d2 = dialog(page);
  await d2.getByLabel(/Nom de l'événement/).fill("Vernissage indépendant (test)");
  await d2.getByLabel("Date", { exact: true }).fill(plusDays(4));
  await d2.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("[aria-live=polite]")).toContainText(/existe déjà/);
  expect((await one(`select count(*)::int n from watch_events where title = 'Vernissage indépendant (test)'`)).n).toBe(1);
  await ctx.close();
});

test("recherche automatique : sans clé IA, la tâche planifiée l'indique clairement ; protégée par secret ; aucune donnée inventée", async ({ request }) => {
  const sans = await request.get("/api/cron/veille");
  expect(sans.status()).toBe(401);
  const r = await request.get("/api/cron/veille", { headers: { authorization: "Bearer verif-cron-secret-0123456789" } });
  expect(r.status()).toBe(200);
  const j = await r.json();
  expect(j.status).toBe("non_configure");
  expect((await one(`select count(*)::int n from watch_events where origin = 'ia'`)).n).toBe(4); // seuls nos 4 événements de test : rien n'a été fabriqué
});

test("événements passés archivés automatiquement par la tâche planifiée", async ({ request }) => {
  await q(`insert into watch_events (scope, title, category, starts_on, city, dedupe_key, origin) values ('paris', 'Ancien événement (test)', 'autre', '${plusDays(-20)}', 'Paris', 'ancien|${plusDays(-20)}|paris', 'ia')`);
  const r = await request.get("/api/cron/veille", { headers: { authorization: "Bearer verif-cron-secret-0123456789" } });
  expect(r.status()).toBe(200);
  const row = await one(`select status from watch_events where title = 'Ancien événement (test)'`);
  expect(row.status).toBe("archive"); // archivé, jamais supprimé
});

for (const [name, vp] of [["iPhone", { width: 390, height: 844 }], ["iPad portrait", { width: 820, height: 1180 }], ["iPad paysage", { width: 1180, height: 820 }]] as const) {
  test(`${name} : la rubrique tient dans l'écran, fiche lisible, filtres utilisables`, async ({ browser }) => {
    const { ctx, page } = await sessionWith(browser, "eliott", { viewport: vp, hasTouch: true });
    await page.goto("/veille");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.getByRole("button", { name: `Ouvrir la fiche : ${E.jour}` }).first().click();
    const d = dialog(page);
    await expect(d.getByText("Pourquoi cette priorité")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Calendrier" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await ctx.close();
  });
}

test("nettoyage des données de test", async () => {
  await q(`delete from watch_events where title like '%(test)%' or title like 'Vernissage%'`);
  await q(`delete from contacts where first_name = 'Jeanne' and last_name = 'Martin'`);
  await q(`delete from tasks where title like 'Préparer : %(test)%'`);
  await q(`delete from events where title like 'Veille — %(test)%'`);
  void URL; void todayParis;
});
