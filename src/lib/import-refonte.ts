import "server-only";
import { and, eq, ilike, ne, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { dedupeKey } from "@/lib/veille-core";
import { syncContactFromEpisode } from "@/lib/pipeline-core";

export const REFONTE_KEY = "refonte-2026-12-01";
export const FINANCE_DOC_KEY = "init:facture-studio-joanne-bell";

/** Document financier attendu (rappel persistant sur l'espace d'Arthur). Idempotent ; rattache le responsable dès qu'Arthur a un compte. */
export async function ensureFinanceDocs(actorId: string) {
  const [arthur] = await db.select({ id: s.users.id }).from(s.users).where(and(ilike(s.users.name, "Arthur%"), eq(s.users.active, true))).limit(1);
  const [ep] = await db.select({ id: s.episodes.id }).from(s.episodes).innerJoin(s.contacts, eq(s.contacts.id, s.episodes.contactId)).where(and(ilike(s.contacts.firstName, "Joanne"), ilike(s.contacts.lastName, "Bell"))).limit(1);
  await db.insert(s.financeDocuments).values({
    title: "Facture du studio — tournage Joanne Bell", kind: "facture", status: "a_recevoir", ownerId: arthur?.id ?? null, episodeId: ep?.id ?? null, createdBy: actorId, automationKey: FINANCE_DOC_KEY,
    note: "À intégrer par Arthur : joindre la facture du studio du tournage de Joanne Bell. Le rappel reste actif tant qu'aucun document n'est ajouté.",
  }).onConflictDoNothing();
  if (arthur) await db.update(s.financeDocuments).set({ ownerId: arthur.id }).where(and(eq(s.financeDocuments.automationKey, FINANCE_DOC_KEY), sql`${s.financeDocuments.ownerId} is null`));
}

/** Lot de la refonte : clôture des urgences liées à Joanne Bell (les historiques sont conservés) et première fiche de festival sourcée. */
export async function importRefonte() {
  const [joanne] = await db.select({ id: s.contacts.id }).from(s.contacts).where(and(ilike(s.contacts.firstName, "Joanne"), ilike(s.contacts.lastName, "Bell"))).limit(1);
  const report: Record<string, unknown> = {};
  if (joanne) {
    const eps = await db.select({ id: s.episodes.id }).from(s.episodes).where(eq(s.episodes.contactId, joanne.id));
    const epIds = eps.map((e) => e.id);
    const tasks = await db.update(s.tasks).set({ status: "termine", updatedAt: new Date() })
      .where(and(ne(s.tasks.status, "termine"), or(eq(s.tasks.contactId, joanne.id), ilike(s.tasks.title, "%Joanne%")))).returning({ id: s.tasks.id });
    let contents = 0;
    for (const id of epIds) {
      const r = await db.update(s.contents).set({ status: "publie", updatedAt: new Date() }).where(and(eq(s.contents.episodeId, id), ne(s.contents.status, "publie"))).returning({ id: s.contents.id });
      contents += r.length;
      await syncContactFromEpisode(id); // le statut de la fiche suit celui des contenus
    }
    const evs = await db.update(s.events).set({ done: true, updatedAt: new Date() }).where(and(eq(s.events.contactId, joanne.id), eq(s.events.done, false), sql`${s.events.rrule} is null`)).returning({ id: s.events.id });
    report.joanne = { taches: tasks.length, contenus: contents, evenements: evs.length };
  }
  // Festival dont les dates sont publiées par plusieurs sources ; la page d'accréditation officielle existe mais porte sur l'édition 2026 : statut « indisponible » pour 2027.
  const key = dedupeKey("Hellfest 2027", "2027-06-17", "Clisson");
  const ins = await db.insert(s.watchEvents).values({
    scope: "europe", title: "Hellfest 2027 (20e édition)", category: "festival", startsOn: "2027-06-17", endsOn: "2027-06-20", city: "Clisson", country: "France",
    isFree: false, websiteUrl: "https://hellfest.fr", dedupeKey: key, origin: "manuel",
    description: "Festival de musiques metal et rock à Clisson (Loire-Atlantique), édition anniversaire.",
    accreditationStatus: "indisponible", pressUrl: "https://hellfest.fr/en/media-accreditation",
    pressConditions: "La page officielle précise que le festival peut refuser toute demande ne répondant pas à ses exigences ; une section décrit l'accès photo et vidéo. La version consultée porte sur l'édition 2026 : la procédure 2027 n'est pas encore confirmée.",
    sources: [{ title: "Hellfest — accréditation média (officiel)", url: "https://hellfest.fr/en/media-accreditation" }, { title: "Sortir à Paris — Hellfest 2027 : nouvelles scènes, tarifs, premières infos", url: "https://www.sortiraparis.com/en/getaways-from-paris/northwest/articles/347744-hellfest-2027-new-stages-4-day-pass-price-first-details-around-the-20th-edition" }],
    statusNote: "Dates : 17 au 20 juin 2027 selon la presse spécialisée. Contact presse et date limite : non communiqués publiquement (à vérifier sur le site officiel).",
  }).onConflictDoNothing().returning({ id: s.watchEvents.id });
  report.festivals = ins.length;
  return report;
}
