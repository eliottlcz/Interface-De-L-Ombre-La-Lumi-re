import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { PIPELINE_LABEL, type PipelineStatus } from "@/lib/labels";
import { categoryOfPipeline, pipelineOfEpisode } from "@/lib/pipeline";
import { todayISO, utcToParis } from "@/lib/dates";

/**
 * Synchronisation descendante : l'avancement de l'épisode et la diffusion de ses contenus
 * déterminent l'état de l'invité dans le CRM (un seul état, jamais deux saisies).
 */
export async function syncContactFromEpisode(episodeId: string, actorId: string | null = null) {
  const [ep] = await db.select().from(s.episodes).where(eq(s.episodes.id, episodeId));
  if (!ep?.contactId) return null;
  const cs = await db.select({ status: s.contents.status }).from(s.contents).where(eq(s.contents.episodeId, episodeId));
  const derived = pipelineOfEpisode(ep.stage, cs);
  if (!derived) return null;
  const [c] = await db.select().from(s.contacts).where(eq(s.contacts.id, ep.contactId));
  if (!c || c.pipelineStatus === derived) return null;
  const patch: Partial<typeof s.contacts.$inferInsert> = { pipelineStatus: derived, category: categoryOfPipeline(derived), responseReceived: true, nextFollowupAt: null, updatedAt: new Date() };
  if (ep.shootDate) patch.shootDate = utcToParis(ep.shootDate).date;
  if (derived === "publiee" || derived === "diffusion_a_terminer") patch.publishDate = (ep.publishedAt ? utcToParis(ep.publishedAt).date : null) ?? c.publishDate ?? todayISO();
  await db.update(s.contacts).set(patch).where(eq(s.contacts.id, c.id));
  await db.insert(s.contactInteractions).values({ contactId: c.id, userId: actorId, type: "changement_statut", subject: `${PIPELINE_LABEL[c.pipelineStatus as PipelineStatus]} → ${PIPELINE_LABEL[derived]} (automatique)` });
  return derived;
}

/** Calendrier : marque comme réalisés les événements d'un épisode dont l'étape est franchie. */
export async function markEpisodeEventsDone(episodeId: string, types: (typeof s.events.$inferSelect)["type"][]) {
  if (!types.length) return;
  await db.update(s.events).set({ done: true, updatedAt: new Date() }).where(and(eq(s.events.episodeId, episodeId), inArray(s.events.type, types)));
}

/** Un contenu publié apparaît au calendrier à sa date de publication et ses événements liés passent en « réalisé ». */
export async function onContentPublished(contentId: string) {
  const [c] = await db.select().from(s.contents).where(eq(s.contents.id, contentId));
  if (!c) return;
  if (c.status === "publie") {
    const day = (c.publishedAt ? utcToParis(c.publishedAt).date : null) ?? c.plannedDate ?? todayISO();
    await db.update(s.contents).set({ plannedDate: c.plannedDate ?? day, publishedAt: c.publishedAt ?? new Date(), updatedAt: new Date() }).where(eq(s.contents.id, c.id));
    await db.update(s.events).set({ done: true, updatedAt: new Date() }).where(eq(s.events.contentId, c.id));
  }
  if (c.episodeId) await syncContactFromEpisode(c.episodeId);
}

export const pendingEmailsSql = sql`lower(trim(pending_owner_email))`;
