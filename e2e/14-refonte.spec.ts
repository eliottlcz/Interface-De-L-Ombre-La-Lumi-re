import { test, expect } from "@playwright/test";
import { dialog, session, sessionWith, sql, plusDays, todayParis } from "./helpers";
import { writeFileSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const q = async (text: string) => { const d = sql(); const r = await d.unsafe(text); await d.end(); return r; };
const one = async (text: string) => (await q(text))[0];

test("idées 100 % manuelles : Eliott ajoute, Arthur voit l'auteur et ajoute la sienne ; modification/suppression réservées à l'auteur", async ({ browser }) => {
  await q(`delete from team_ideas`);
  const eliott = await session(browser, "eliott");
  const arthur = await session(browser, "arthur");
  await eliott.page.goto("/idees");
  await expect(eliott.page.getByText(/clé d'IA|Configuration manquante|Générer/)).toHaveCount(0);
  await eliott.page.getByRole("button", { name: "Ajouter une idée" }).first().click();
  await dialog(eliott.page).getByLabel(/^Idée/).fill("Série sur les métiers de plateau (test)");
  await dialog(eliott.page).getByLabel("Détails").fill("Un épisode par métier");
  await dialog(eliott.page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(eliott.page.getByText("Série sur les métiers de plateau (test)")).toBeVisible();
  // Arthur la voit (synchro), avec l'auteur
  await arthur.page.goto("/idees");
  const carte = arthur.page.locator("article", { hasText: "Série sur les métiers de plateau" });
  await expect(carte).toBeVisible();
  await expect(carte).toContainText("Eliott");
  // Arthur ajoute la sienne
  await arthur.page.getByRole("button", { name: "Ajouter une idée" }).first().click();
  await dialog(arthur.page).getByLabel(/^Idée/).fill("Interview en lieu insolite (test)");
  await dialog(arthur.page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(arthur.page.locator("article", { hasText: "Interview en lieu insolite" })).toContainText("Arthur");
  await expect.poll(async () => (await one(`select count(*)::int n from team_ideas where title like '%(test)%'`)).n).toBe(2);
  // persistance après rechargement
  await eliott.page.reload();
  await expect(eliott.page.getByText("Interview en lieu insolite (test)")).toBeVisible();
  // l'auteur seul peut modifier / supprimer (Arthur n'a pas de bouton sur l'idée d'Eliott ; l'admin Eliott peut tout)
  await expect(carte.getByRole("button", { name: "Modifier" })).toHaveCount(0); // seul l'auteur peut modifier ou supprimer
  await expect(carte.getByRole("button", { name: "Supprimer l'idée" })).toHaveCount(0);
  const mienne = eliott.page.locator("article", { hasText: "Série sur les métiers de plateau" });
  await mienne.getByRole("button", { name: "Modifier" }).click();
  await dialog(eliott.page).getByLabel(/^Idée/).fill("Série sur les métiers de plateau — v2 (test)");
  await dialog(eliott.page).getByRole("button", { name: "Enregistrer" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from team_ideas where title like '%v2 (test)'`)).n).toBe(1);
  await eliott.page.locator("article", { hasText: "v2 (test)" }).getByRole("button", { name: "Supprimer l'idée" }).click();
  await eliott.page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from team_ideas where title like '%v2 (test)'`)).n).toBe(0);
  await q(`delete from team_ideas where title like '%(test)%'`);
  await eliott.ctx.close(); await arthur.ctx.close();
});

test("agendas : rappel personnel d'Eliott et d'Arthur, événement commun visible des deux, cocher, supprimer, persistance", async ({ browser }) => {
  await q(`delete from events where title like '%(test)%'`);
  const eliott = await session(browser, "eliott");
  const arthur = await session(browser, "arthur");
  const add = async (page: typeof eliott.page, title: string, shared: boolean) => {
    await page.goto("/a-ne-pas-oublier");
    await page.getByRole("button", { name: "Ajouter un rappel ou un événement" }).click();
    const d = dialog(page);
    await d.getByLabel(/^Intitulé/).fill(title);
    await d.getByLabel(/^Date/).fill(plusDays(2));
    if (shared) await d.getByLabel(/Événement commun/).check();
    await d.getByRole("button", { name: "Enregistrer" }).click();
    await expect.poll(async () => (await one(`select count(*)::int n from events where title = '${title.replace(/'/g, "''")}'`)).n).toBe(1);
  };
  await add(eliott.page, "Rappel d'Eliott (test)", false);
  await add(arthur.page, "Rappel d'Arthur (test)", false);
  await add(eliott.page, "Point commun (test)", true);
  const e = await one(`select u.email, e.shared from events e join users u on u.id = e.assignee_id where e.title = 'Rappel d''Eliott (test)'`);
  expect(e).toMatchObject({ email: "eliott@test.local", shared: false });
  // séparation : l'agenda d'Arthur ne montre pas le rappel d'Eliott, mais montre l'événement commun
  await arthur.page.goto("/a-ne-pas-oublier");
  const ag = arthur.page.getByTestId("agendas");
  await ag.getByRole("tab", { name: /Arthur/ }).click();
  await expect(ag.getByText("Rappel d'Arthur (test)").first()).toBeVisible();
  await expect(ag.getByText("Rappel d'Eliott (test)")).toHaveCount(0);
  await expect(ag.getByText("Point commun (test)").first()).toBeVisible();
  await ag.getByRole("tab", { name: "Commun" }).click();
  await expect(ag.getByText("Point commun (test)").first()).toBeVisible();
  await expect(ag.getByText("Rappel d'Arthur (test)")).toHaveCount(0);
  // Eliott voit l'événement commun dans le sien
  await eliott.page.goto("/a-ne-pas-oublier");
  await expect(eliott.page.getByTestId("agendas").getByText("Point commun (test)").first()).toBeVisible();
  // cocher + supprimer
  await ag.getByRole("tab", { name: /Arthur/ }).click();
  await ag.locator("li button", { hasText: "Rappel d'Arthur (test)" }).click();
  await dialog(arthur.page).getByRole("button", { name: "Marquer comme fait" }).click();
  await expect.poll(async () => (await one(`select done from events where title = 'Rappel d''Arthur (test)'`)).done).toBe(true);
  await arthur.page.reload();
  await arthur.page.getByTestId("agendas").getByRole("tab", { name: /Arthur/ }).click();
  await expect(arthur.page.getByTestId("agendas").locator("li button", { hasText: "Rappel d'Arthur (test)" })).toHaveCount(0); // fait : n'est plus « à venir »
  // suppression d'un rappel (celui d'Eliott, depuis son agenda)
  await eliott.page.reload();
  await eliott.page.getByTestId("agendas").locator("li button", { hasText: "Rappel d'Eliott (test)" }).click();
  await dialog(eliott.page).getByRole("button", { name: "Supprimer" }).click();
  await eliott.page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from events where title = 'Rappel d''Eliott (test)'`)).n).toBe(0);
  await eliott.ctx.close(); await arthur.ctx.close();
});

test("vue d'ensemble : indicateurs conservés, agendas d'Eliott et d'Arthur, événements communs", async ({ browser }) => {
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/");
  await expect(page.getByText("Indicateurs généraux")).toBeVisible();
  const p = page.getByTestId("pilotage");
  await expect(p.getByTestId("agenda-eliott")).toBeVisible();
  await expect(p.getByTestId("agenda-arthur")).toBeVisible();
  await expect(p.getByText("Prochains événements communs")).toBeVisible();
  await expect(p.getByText("Point commun (test)").first()).toBeVisible();
  await expect(p.getByTestId("agenda-arthur").getByText("Point commun (test)")).toBeVisible(); // visible dans les deux agendas
  await expect(p.getByText("Échéances prioritaires")).toBeVisible();
  // ordre : indicateurs avant les agendas
  const y = async (l: ReturnType<typeof page.locator>) => (await l.boundingBox())!.y;
  expect(await y(page.getByText("Indicateurs généraux"))).toBeLessThan(await y(p));
  await ctx.close();
});

test("facture du studio Joanne Bell : rappel persistant sur l'espace d'Arthur, pièce jointe, traçabilité, lien depuis Ressources", async ({ browser }) => {
  const [a] = await q(`select id from users where email = 'arthur@test.local'`);
  const [e] = await q(`select id from users where email = 'eliott@test.local'`);
  await q(`delete from finance_documents where title like '%(test)%'`);
  await q(`update users set permission_overrides = '{"finances.voir": true, "finances.modifier": true}'::jsonb where email = 'arthur@test.local'`); // Arthur peut joindre la facture
  const arthur = await session(browser, "arthur");
  const eliott = await session(browser, "eliott");
  await eliott.page.goto("/finances");
  await eliott.page.getByRole("button", { name: "Demander un document" }).click();
  await dialog(eliott.page).getByLabel(/^Document/).fill("Facture du studio Joanne Bell (test)");
  await dialog(eliott.page).getByLabel(/Responsable/).selectOption({ label: "Arthur Pomarede" });
  await dialog(eliott.page).getByRole("button", { name: "Enregistrer" }).click();
  await expect.poll(async () => (await one(`select count(*)::int n from finance_documents where title like '%Joanne Bell (test)'`)).n).toBe(1);
  // rappel actif chez Arthur
  await arthur.page.goto("/a-ne-pas-oublier");
  await expect(arthur.page.getByText("Intégrer : Facture du studio Joanne Bell (test)").first()).toBeVisible();
  await arthur.page.goto("/");
  await expect(arthur.page.getByText("Intégrer : Facture du studio Joanne Bell (test)").first()).toBeVisible();
  // pièce jointe réelle
  writeFileSync("/tmp/facture-test.pdf", "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
  await arthur.page.goto("/finances");
  const carte = arthur.page.getByTestId("docs-financiers").locator("[id]", { hasText: "Joanne Bell (test)" }).first();
  await expect(carte).toContainText("À recevoir");
  await carte.locator("input[type=file]").setInputFiles("/tmp/facture-test.pdf");
  await expect.poll(async () => (await one(`select status, added_by from finance_documents where title like '%Joanne Bell (test)'`)).status).toBe("integree");
  const d = await one(`select added_by, added_at from finance_documents where title like '%Joanne Bell (test)'`);
  expect(d.added_by).toBe(a.id); expect(d.added_at).not.toBeNull();
  // le rappel s'arrête
  await arthur.page.goto("/a-ne-pas-oublier");
  await expect(arthur.page.getByText("Intégrer : Facture du studio Joanne Bell (test)")).toHaveCount(0);
  // consultable depuis Ressources sans doublon, téléchargeable
  await arthur.page.goto("/ressources");
  await arthur.page.getByRole("tab", { name: /Factures et documents financiers/ }).click();
  const lien = arthur.page.getByTestId("ressources-financier").getByRole("link", { name: /facture-test\.pdf/ });
  await expect(lien).toBeVisible();
  const n = (await one(`select count(*)::int n from attachments where filename = 'facture-test.pdf'`)).n;
  expect(n).toBe(1);
  const res = await arthur.page.request.get((await lien.getAttribute("href"))!);
  expect(res.status()).toBe(200); expect((await res.body()).length).toBeGreaterThan(20);
  void e;
  await q(`delete from attachments where filename = 'facture-test.pdf'`);
  await q(`delete from finance_documents where title like '%(test)%'`);
  await q(`update users set permission_overrides = '{}'::jsonb where email = 'arthur@test.local'`);
  await eliott.ctx.close(); await arthur.ctx.close();
});

test("ressources : nouvelles rubriques, ajout d'un fichier téléchargeable (miniature YouTube), plus de studio de miniatures", async ({ browser }) => {
  await q(`delete from resources where title like '%(test)%'`);
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/ressources");
  for (const l of ["Identité visuelle", "Miniatures YouTube", "Médias et communication", "Documents administratifs", "Factures et documents financiers", "Modèles et documents de travail"])
    await expect(page.getByRole("tab", { name: new RegExp(l) })).toBeVisible();
  await page.getByRole("tab", { name: /Miniatures YouTube/ }).click();
  await page.getByRole("button", { name: "Ajouter une ressource" }).click();
  await dialog(page).getByLabel("Titre").fill("Miniature de test (test)");
  await dialog(page).getByRole("button", { name: /enregistrer/i }).click();
  await page.getByText("Miniature de test (test)").first().click();
  await dialog(page).locator("input[type=file]").setInputFiles("public/brand/logo-tile.png");
  await expect.poll(async () => (await one(`select count(*)::int n from attachments where entity_type = 'resource' and filename = 'logo-tile.png'`)).n).toBe(1);
  const [att] = await q(`select id from attachments where filename = 'logo-tile.png' order by created_at desc limit 1`);
  const res = await page.request.get(`/api/attachments/${att.id}`);
  expect(res.status()).toBe(200); expect(res.headers()["content-type"]).toContain("image/png");
  const r = await page.goto("/miniatures");
  expect(r?.status()).toBe(404); // le studio de miniatures n'existe plus
  await expect(page.getByRole("link", { name: "Miniatures", exact: true })).toHaveCount(0);
  await q(`delete from attachments where filename = 'logo-tile.png' and entity_type = 'resource'`);
  await q(`delete from resources where title like '%(test)%'`);
  await ctx.close();
});

for (const [name, vp] of [["iPhone", { width: 390, height: 844 }], ["iPad", { width: 820, height: 1180 }], ["ordinateur", { width: 1440, height: 900 }]] as const) {
  test(`${name} : idées, agendas, finances, ressources, vue d'ensemble sans débordement`, async ({ browser }) => {
    const { ctx, page } = await sessionWith(browser, "arthur", { viewport: vp, hasTouch: name !== "ordinateur" });
    for (const url of ["/", "/idees", "/a-ne-pas-oublier", "/finances", "/ressources", "/veille"]) {
      await page.goto(url);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), url).toBe(true);
    }
    await ctx.close();
  });
}

test("miniatures : import de plusieurs photos d'un coup (photothèque), aperçu et téléchargement", async ({ browser }) => {
  await q(`delete from resources where section = 'miniatures' and title like 'photo test%'`);
  const { ctx, page } = await session(browser, "eliott");
  await page.goto("/ressources");
  await page.getByRole("tab", { name: /Miniatures YouTube/ }).click();
  await page.locator("input[type=file][aria-label='Choisir des photos']").setInputFiles(["public/brand/logo-tile.png", "public/brand/icon-512.png"]);
  await expect.poll(async () => (await one(`select count(*)::int n from resources r join attachments a on a.entity_id = r.id where r.section = 'miniatures' and a.filename in ('logo-tile.png','icon-512.png')`)).n).toBe(2);
  await page.reload();
  await page.getByRole("tab", { name: /Miniatures YouTube/ }).click();
  await expect(page.locator("img[alt='logo tile']")).toBeVisible();
  const [att] = await q(`select a.id from attachments a join resources r on r.id = a.entity_id where r.section = 'miniatures' and a.filename = 'icon-512.png' limit 1`);
  const res = await page.request.get(`/api/attachments/${att.id}`);
  expect(res.status()).toBe(200); expect(res.headers()["content-type"]).toContain("image/png");
  await q(`delete from attachments where filename in ('logo-tile.png','icon-512.png') and entity_type = 'resource'`);
  await q(`delete from resources where section = 'miniatures' and title in ('logo tile','icon 512')`);
  await ctx.close();
});

test("nettoyage", async () => {
  await q(`delete from events where title like '%(test)%'`);
  void todayParis;
});
