import { test, expect } from "@playwright/test";
import { dialog, session, sessionWith, sql, plusDays } from "./helpers";

test.describe.configure({ mode: "serial" });
const q = async (text: string) => { const d = sql(); const r = await d.unsafe(text); await d.end(); return r; };
const one = async (text: string) => (await q(text))[0];
const E = { pf: "Projection gratuite Paris (test)", pp: "Concert payant Paris (test)", ef: "Rencontre gratuite Bruxelles (test)", ep: "Festival payant Berlin (test)", annule: "Concert annulé (test)" };

const ins = (title: string, scope: string, free: boolean | null, d: number, city: string, country: string, extra = "") => q(`
  insert into watch_events (scope, title, description, category, starts_on, venue, city, country, price_text, is_free, sources, dedupe_key, origin, website_url ${extra ? ", " + extra.split("|")[0] : ""})
  values ('${scope}', '${title}', 'Description de test', 'musique', '${plusDays(d)}', 'Salle de test', '${city}', '${country}', ${free ? "null" : "'12 €'"}, ${free === null ? "null" : free}, '[{"title":"Site officiel","url":"https://officiel.example/page"}]'::jsonb,
    '${title.toLowerCase().replace(/[^a-z]+/g, "-")}|${plusDays(d)}|${city.toLowerCase()}', 'manuel', 'https://officiel.example/${d}' ${extra ? ", " + extra.split("|")[1] : ""})`);

test("préparation : événements de test (jamais en production)", async () => {
  await q(`delete from watch_events where title like '%(test)%' or title like 'Vernissage%'`);
  await ins(E.pf, "paris", true, 3, "Paris", "France", "accreditation_status|'ouvert'");
  await ins(E.pp, "paris", false, 4, "Paris", "France");
  await ins(E.ef, "europe", true, 6, "Bruxelles", "Belgique");
  await ins(E.ep, "europe", false, 8, "Berlin", "Allemagne", "accreditation_status, press_contact|'a_venir', 'presse@festival.example'");
  await ins(E.annule, "paris", false, 9, "Paris", "France", "status|'annule'");
});

test("quatre sections ordonnées : Paris gratuit, Paris payant, Europe gratuit, Europe payant", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await page.getByRole("button", { name: "Tout" }).first().click();
  const liste = page.getByTestId("veille-liste");
  for (const n of [1, 2, 3, 4]) await expect(liste.getByTestId(`section-${n}`)).toBeVisible();
  const titles = await liste.locator("h3").allInnerTexts();
  expect(titles.map((t) => t.replace(/\s+/g, " ")).join("|")).toMatch(/Paris gratuit.*Paris payant.*Europe gratuit.*Europe payant/i);
  await expect(liste.getByTestId("section-1").getByRole("button", { name: `Ouvrir la fiche : ${E.pf}` })).toBeVisible();
  await expect(liste.getByTestId("section-4").getByRole("button", { name: `Ouvrir la fiche : ${E.ep}` })).toBeVisible();
  await ctx.close();
});

test("« 5 événements à ne pas manquer » : au plus 5, visibles, avec lien et conditions ; aucune mention d'IA", async ({ browser }) => {
  for (let i = 0; i < 4; i++) await ins(`Extra ${i} (test)`, "paris", true, 10 + i, "Paris", "France");
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  const top = page.getByTestId("top5");
  await expect(top.getByRole("heading", { name: /5 événements à ne pas manquer/ })).toBeVisible();
  await expect(top.getByTestId("top-event")).toHaveCount(5);
  await expect(top.getByText("Intérêt pour le média").first()).toBeVisible();
  await expect(top.getByRole("link", { name: /Lien officiel|Billetterie/ }).first()).toBeVisible();
  await expect(page.getByText(/analyse par IA|clé d'IA/i)).toHaveCount(0);
  await ctx.close();
});

test("accréditations presse : filtre, fiche, suivi de la demande persistant", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await page.getByRole("button", { name: "Tout" }).first().click();
  await page.getByLabel("Accréditations presse").check();
  const liste = page.getByTestId("veille-liste");
  await expect(liste.getByRole("button", { name: `Ouvrir la fiche : ${E.pf}` })).toBeVisible();
  await expect(liste.getByRole("button", { name: `Ouvrir la fiche : ${E.pp}` })).toHaveCount(0);
  await page.getByRole("combobox", { name: /Statut de l'accréditation/ }).selectOption("a_venir");
  await expect(liste.getByRole("button", { name: `Ouvrir la fiche : ${E.pf}` })).toHaveCount(0);
  await liste.getByRole("button", { name: `Ouvrir la fiche : ${E.ep}` }).click();
  const d = dialog(page);
  await expect(d.getByTestId("accreditation")).toContainText("presse@festival.example");
  await expect(d.getByTestId("accreditation")).toContainText("Non communiquée"); // date limite inconnue : dite telle quelle
  for (const [label, key] of [["Demande envoyée", "demande_envoyee"], ["En attente de réponse", "en_attente"], ["Acceptée", "acceptee"]] as const) {
    await d.getByRole("button", { name: label }).click();
    await expect.poll(async () => (await one(`select accreditation_workflow w from watch_events where title = '${E.ep}'`)).w).toBe(key);
  }
  await page.reload();
  await expect(page.getByLabel("Accréditations presse")).toBeVisible();
  await ctx.close();
});

test("suivi : favori, « Nous allons y assister », attribution, notes", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await page.getByRole("button", { name: "Tout" }).first().click();
  await page.getByTestId("veille-liste").getByRole("button", { name: `Ouvrir la fiche : ${E.pp}` }).click();
  const d = dialog(page);
  await d.getByRole("button", { name: "Ajouter aux favoris" }).click();
  await expect.poll(async () => (await one(`select favorite from watch_events where title = '${E.pp}'`)).favorite).toBe(true);
  await d.getByRole("button", { name: "Nous allons y assister" }).click();
  await expect.poll(async () => (await one(`select workflow from watch_events where title = '${E.pp}'`)).workflow).toBe("participation");
  await d.getByLabel("Notes personnelles").fill("Penser à apporter le matériel");
  await d.getByLabel("Notes personnelles").blur();
  await expect.poll(async () => (await one(`select notes from watch_events where title = '${E.pp}'`)).notes).toBe("Penser à apporter le matériel");
  await ctx.close();
});

test("transfert : calendrier (sans doublon) et mission liée", async ({ browser }) => {
  await q(`delete from events where title like 'Veille — %(test)%'`);
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  await page.getByRole("button", { name: "Tout" }).first().click();
  await page.getByTestId("veille-liste").getByRole("button", { name: `Ouvrir la fiche : ${E.pf}` }).click();
  const d = dialog(page);
  await d.getByRole("button", { name: "Ajouter au calendrier" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from events where title = 'Veille — ${E.pf}'`)).n).toBe(1);
  await expect(d.getByRole("button", { name: "Déjà au calendrier" })).toBeDisabled();
  await d.getByRole("button", { name: "Créer une mission" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from tasks where title = 'Préparer : ${E.pf}'`)).n).toBe(1);
  await ctx.close();
});

test("ajout manuel avec accréditation ; doublon refusé", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/veille");
  const fill = async () => {
    await page.getByRole("button", { name: "Ajouter un événement" }).click();
    const d = dialog(page);
    await d.getByLabel(/Nom de l'événement/).fill("Vernissage indépendant (test)");
    await d.getByLabel(/^Date \*$/).fill(plusDays(4));
    await d.getByLabel("Lieu précis").fill("Galerie de la Butte");
    return d;
  };
  const d = await fill();
  await d.getByLabel("Accréditation presse", { exact: true }).selectOption("ouvert");
  await d.getByLabel("E-mail ou contact presse public").fill("presse@galerie.example");
  await d.getByRole("button", { name: "Enregistrer" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from watch_events where title = 'Vernissage indépendant (test)'`)).n).toBe(1);
  const r = await one(`select origin, city, accreditation_status s, press_contact c from watch_events where title = 'Vernissage indépendant (test)'`);
  expect(r).toMatchObject({ origin: "manuel", s: "ouvert", c: "presse@galerie.example" });
  const d2 = await fill();
  await d2.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("[aria-live=polite]")).toContainText(/existe déjà/);
  expect((await one(`select count(*)::int n from watch_events where title = 'Vernissage indépendant (test)'`)).n).toBe(1);
  await ctx.close();
});

test("tâche planifiée : protégée, sans IA, rien de fabriqué ; événements passés archivés", async ({ request }) => {
  expect((await request.get("/api/cron/veille")).status()).toBe(401);
  await q(`insert into watch_events (scope, title, category, starts_on, city, dedupe_key, origin) values ('paris', 'Ancien événement (test)', 'autre', '${plusDays(-20)}', 'Paris', 'ancien|${plusDays(-20)}|paris', 'manuel')`);
  const r = await request.get("/api/cron/veille", { headers: { authorization: "Bearer verif-cron-secret-0123456789" } });
  expect(r.status()).toBe(200);
  expect((await one(`select status from watch_events where title = 'Ancien événement (test)'`)).status).toBe("archive");
  expect((await one(`select count(*)::int n from watch_events where origin = 'ia'`)).n).toBe(0);
});

for (const [name, vp] of [["iPhone", { width: 390, height: 844 }], ["iPad portrait", { width: 820, height: 1180 }], ["iPad paysage", { width: 1180, height: 820 }]] as const) {
  test(`${name} : la rubrique tient dans l'écran`, async ({ browser }) => {
    const { ctx, page } = await sessionWith(browser, "eliott", { viewport: vp, hasTouch: true });
    await page.goto("/veille");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await expect(page.getByTestId("top5")).toBeVisible();
    await page.getByTestId("top5").getByTestId("top-event").first().getByRole("button").first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await ctx.close();
  });
}

test("nettoyage des données de test", async () => {
  await q(`delete from watch_events where title like '%(test)%' or title like 'Vernissage%'`);
  await q(`delete from tasks where title like 'Préparer : %(test)%'`);
  await q(`delete from events where title like 'Veille — %(test)%'`);
});
