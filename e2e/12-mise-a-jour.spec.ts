import { test, expect } from "@playwright/test";
import { session, sql } from "./helpers";

test.describe.configure({ mode: "serial" });
const q = async (text: string) => { const d = sql(); const r = await d.unsafe(text); await d.end(); return r; };

test("les données initiales sont créées une seule fois à la première connexion d'un administrateur", async ({ browser }) => {
  const eliott = await session(browser, "eliott");
  await eliott.page.goto("/crm?statut=tous");
  for (const n of ["Joanne Bell", "Jean-Michel Fauvergue", "Théodore Bonnet", "Raphaël Jouzeau", "Michel Ocelot"]) await expect(eliott.page.getByText(n).first()).toBeVisible();
  await eliott.page.goto("/crm?statut=tous");
  const [{ n }] = await q(`select count(*)::int n from contacts where last_name in ('Bell','Fauvergue','Bonnet','Jouzeau','Ocelot')`);
  expect(n).toBe(5);
  const [{ k }] = await q(`select count(*)::int k from data_imports where key = 'mise-a-jour-2026-11-29'`);
  expect(k).toBe(1);
  await eliott.ctx.close();
});

test("statuts propagés : Joanne Bell publiée sur YouTube mais diffusion à terminer ; Jean-Michel Fauvergue interview confirmée le 9 décembre à 10h30", async () => {
  const [j] = await q(`select pipeline_status from contacts where last_name = 'Bell'`);
  expect(j.pipeline_status).toBe("diffusion_a_terminer");
  const [e] = await q(`select to_char(starts_at at time zone 'Europe/Paris', 'YYYY-MM-DD HH24:MI') t from events where title like 'Interview — Jean-Michel%'`);
  expect(e.t).toBe("2026-12-09 10:30");
  const [p] = await q(`select count(*)::int n from episodes where contact_id in (select id from contacts where last_name in ('Bell','Fauvergue'))`);
  expect(p.n).toBe(2);
});

test("finances : les lignes de Joanne Bell restent « montant en attente », sans montant inventé", async ({ browser }) => {
  const rows = await q(`select amount_cents, amount_pending from transactions where description like 'Joanne Bell%'`);
  expect(rows.length).toBe(2);
  for (const r of rows) { expect(r.amount_cents).toBeNull(); expect(r.amount_pending).toBe(true); }
  const eliott = await session(browser, "eliott");
  await eliott.page.goto("/finances");
  await expect(eliott.page.getByText(/Joanne Bell — frais de studio/).first()).toBeVisible();
  await eliott.ctx.close();
});

test("missions, objectif quotidien, projets communs et point hebdomadaire présents", async ({ browser }) => {
  const eliott = await session(browser, "eliott");
  await eliott.page.goto("/missions?espace=tout");
  await expect(eliott.page.getByText("Contacter la Gaîté Lyrique").first()).toBeVisible();
  await expect(eliott.page.getByText(/Démarcher .*2 nouveaux invités/).first()).toBeVisible();
  await expect(eliott.page.getByText("Créer la société").first()).toBeVisible();
  await eliott.page.goto("/a-ne-pas-oublier");
  await expect(eliott.page.getByText("Créer les comptes Deezer").first()).toBeVisible();
  const [w] = await q(`select rrule from events where title like 'POINT HEBDOMADAIRE%'`);
  expect(w.rrule).toBe("FREQ=WEEKLY;BYDAY=SU");
  await eliott.ctx.close();
});

test("le calendrier affiche le point hebdomadaire sur plusieurs semaines et exporte un .ics", async ({ browser }) => {
  const eliott = await session(browser, "eliott");
  const res = await eliott.page.request.get("/api/calendrier");
  expect(res.status()).toBe(200);
  const ics = await res.text();
  expect(ics).toContain("BEGIN:VCALENDAR");
  expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=SU");
  await eliott.ctx.close();
});

test("idées : ajout manuel dans Ressources avec liens", async ({ browser }) => {
  const eliott = await session(browser, "eliott");
  await eliott.page.goto("/ressources");
  await eliott.page.getByRole("tab", { name: /^Idées/ }).click();
  await eliott.page.getByRole("button", { name: /ajouter une idée/i }).click();
  const d = eliott.page.getByRole("dialog");
  await d.getByLabel("Titre").fill("Portrait d'un monteur son");
  await d.getByLabel(/Autres liens/).fill("https://exemple.org/portrait");
  await d.getByRole("button", { name: /enregistrer/i }).click();
  await expect(eliott.page.getByText("Portrait d'un monteur son").first()).toBeVisible();
  const [r] = await q(`select links from resources where title = 'Portrait d''un monteur son'`);
  expect(JSON.stringify(r.links)).toContain("exemple.org/portrait");
  await eliott.ctx.close();
});

test("studio de miniatures : import d'une image et téléchargement", async ({ browser }) => {
  const eliott = await session(browser, "eliott");
  await eliott.page.goto("/miniatures");
  await eliott.page.getByLabel("Importer une photo").setInputFiles("public/brand/logo-tile.png");
  await eliott.page.getByLabel("Titre", { exact: true }).fill("Test miniature");
  const [dl] = await Promise.all([eliott.page.waitForEvent("download"), eliott.page.getByRole("button", { name: /télécharger/i }).click()]);
  expect(dl.suggestedFilename()).toBe("miniature.png");
  await eliott.ctx.close();
});
