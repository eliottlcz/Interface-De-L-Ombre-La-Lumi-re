import { test, expect, devices } from "@playwright/test";
import { session, sessionWith } from "./helpers";

const PAGES = ["/", "/missions", "/crm", "/production", "/calendrier", "/contenus", "/checklists", "/finances", "/statistiques", "/idees", "/ressources", "/ressources/coffre-fort", "/drive", "/activite", "/parametres", "/parametres?onglet=equipe", "/parametres?onglet=integrations", "/parametres?onglet=journal", "/parametres?onglet=donnees", "/a-ne-pas-oublier"];

/** Tout bouton, lien ou champ visible doit avoir un nom accessible (lecteur d'écran, commande vocale, infobulle). */
async function sansNom(page: import("@playwright/test").Page) {
  return page.evaluate(() => [...document.querySelectorAll("button, a[href], [role=button], input:not([type=hidden]), select, textarea")].filter((e) => {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false;
    const cs = getComputedStyle(e); if (cs.visibility === "hidden" || cs.display === "none") return false;
    if (e.closest("details:not([open])") && !e.closest("summary")) return false; // contenu d'un volet replié : non affiché
    const el = e as HTMLInputElement;
    const name = (e.getAttribute("aria-label") || e.getAttribute("title") || (e as HTMLElement).innerText || el.value || e.getAttribute("placeholder") || e.querySelector("img[alt]:not([alt=\"\"])")?.getAttribute("alt") || "").trim();
    const lie = e.getAttribute("aria-labelledby") || (e.id && document.querySelector(`label[for="${e.id}"]`)) || e.closest("label");
    return !name && !lie;
  }).map((e) => `${e.tagName.toLowerCase()} « ${((e.parentElement as HTMLElement)?.innerText || "").trim().slice(0, 50).replace(/\n/g, " ")} » [${String(e.className).split(" ").slice(0, 3).join(" ")}]`));
}

for (const [nom, ouvrir] of [
  ["ordinateur", (b: import("@playwright/test").Browser) => session(b, "eliott")],
  ["iPhone", (b: import("@playwright/test").Browser) => sessionWith(b, "eliott", { ...devices["iPhone 14"] })],
] as const) {
  test(`accessibilité (${nom}) : aucun bouton, lien ou champ sans nom sur ${PAGES.length} pages`, async ({ browser }) => {
    test.setTimeout(240_000);
    const { ctx, page } = await ouvrir(browser);
    const problemes: string[] = [];
    for (const u of PAGES) {
      await page.goto(u, { waitUntil: "load" }); await page.waitForTimeout(500);
      for (const s of await sansNom(page)) problemes.push(`${u} → ${s}`);
    }
    expect(problemes, "Éléments sans nom accessible :\n" + problemes.join("\n")).toEqual([]);
    await ctx.close();
  });
}
