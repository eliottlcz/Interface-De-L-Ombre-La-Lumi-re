import "server-only";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { addDaysISO, todayISO, utcToParis } from "@/lib/dates";
import { PIPELINE_LABEL, pipelineIndex, stageIndex, type PipelineStatus } from "@/lib/labels";
import { categoryOfPipeline, episodeStageFor } from "@/lib/pipeline";
import { onEpisodeStage, onGuestConfirmed, markStagesUpTo, type AutomationReport } from "@/lib/automations";
import { syncContactFromEpisode, markEpisodeEventsDone } from "@/lib/pipeline-core";
import { audit } from "@/lib/audit";

type Actor = { id: string; name: string };
export type PipelineOpts = {
  shootDate?: Date | null; shootLocation?: string | null; producerId?: string | null; createDrive?: boolean;
  /** Rattrapage d'un projet déjà avancé : crée l'épisode à la bonne étape sans tâches ni rappels rétroactifs. */
  historical?: boolean; episodeTitle?: string;
};

/**
 * Point d'entrée unique pour changer l'état d'avancement d'un invité.
 * Met à jour la fiche CRM, puis fait avancer (jamais reculer) l'épisode, le calendrier et les tâches liées.
 */
export async function setContactPipeline(contactId: string, target: PipelineStatus, actor: Actor, opts: PipelineOpts = {}) {
  const r: AutomationReport = { created: [], skipped: [] };
  const [c] = await db.select().from(s.contacts).where(eq(s.contacts.id, contactId));
  if (!c) throw new Error("⚠ Contact introuvable");
  const name = `${c.firstName} ${c.lastName}`.trim();
  const from = c.pipelineStatus as PipelineStatus;
  const today = todayISO();

  const patch: Partial<typeof s.contacts.$inferInsert> = { pipelineStatus: target, category: categoryOfPipeline(target), updatedAt: new Date() };
  if (target === "contact_envoye" || target === "en_attente_reponse") {
    patch.lastContactAt = c.lastContactAt ?? new Date();
    patch.nextFollowupAt = c.nextFollowupAt ?? addDaysISO(today, 7);
  }
  if (target === "relance_a_effectuer") patch.nextFollowupAt = c.nextFollowupAt && c.nextFollowupAt <= today ? c.nextFollowupAt : today;
  if (pipelineIndex(target) >= pipelineIndex("reponse_positive")) { patch.responseReceived = true; patch.nextFollowupAt = null; }
  await db.update(s.contacts).set(patch).where(eq(s.contacts.id, contactId));
  // Premier contact : passer un invité à « contact envoyé » (ou plus loin) enregistre le premier échange → suivi de l'objectif quotidien
  if (pipelineIndex(from) < pipelineIndex("contact_envoye") && pipelineIndex(target) >= pipelineIndex("contact_envoye")) {
    const [dejaContacte] = await db.select({ id: s.contactInteractions.id }).from(s.contactInteractions).where(and(eq(s.contactInteractions.contactId, contactId), eq(s.contactInteractions.type, "mail_envoye"))).limit(1);
    if (!dejaContacte && !opts.historical) await db.insert(s.contactInteractions).values({ contactId, userId: actor.id, type: "mail_envoye", subject: "Premier contact" });
  }
  if (from !== target) {
    await db.insert(s.contactInteractions).values({ contactId, userId: actor.id, type: "changement_statut", subject: `${PIPELINE_LABEL[from]} → ${PIPELINE_LABEL[target]}` });
    await audit({ userId: actor.id, action: "contact.statut", entityType: "contact", entityId: contactId, summary: `${name} → ${PIPELINE_LABEL[target]}` });
  }

  // Épisode : ne fait qu'avancer
  const stage = episodeStageFor(target);
  if (stage) {
    let [ep] = await db.select().from(s.episodes).where(and(eq(s.episodes.contactId, contactId), isNull(s.episodes.archivedAt))).limit(1);
    if (!ep && !opts.historical && target === "interview_confirmee") {
      const g = await onGuestConfirmed({ contactId, actor, createEpisode: true, episodeTitle: opts.episodeTitle, shootDate: opts.shootDate, shootLocation: opts.shootLocation, producerId: opts.producerId, createDrive: opts.createDrive ?? false });
      r.created.push(...g.created); r.skipped.push(...g.skipped);
    } else if (!ep) {
      [ep] = await db.insert(s.episodes).values({ title: opts.episodeTitle?.trim() || name, contactId, stage, producerId: opts.producerId ?? actor.id, shootDate: opts.shootDate ?? null, shootLocation: opts.shootLocation ?? null, createdBy: actor.id }).returning();
      await markStagesUpTo(ep.id, stage, actor.id);
      r.created.push(`Fiche épisode « ${ep.title} »`);
      if (!opts.historical && stage !== "confirme") await onEpisodeStage(ep.id, stage, actor);
    } else {
      const patchEp: Partial<typeof s.episodes.$inferInsert> = { updatedAt: new Date() };
      if (opts.shootDate) patchEp.shootDate = opts.shootDate;
      if (opts.shootLocation) patchEp.shootLocation = opts.shootLocation;
      if (Object.keys(patchEp).length > 1) await db.update(s.episodes).set(patchEp).where(eq(s.episodes.id, ep.id));
      if (stageIndex(ep.stage) < stageIndex(stage)) {
        if (opts.historical) {
          await db.update(s.episodes).set({ stage, updatedAt: new Date() }).where(eq(s.episodes.id, ep.id));
          await markStagesUpTo(ep.id, stage, actor.id);
        } else await onEpisodeStage(ep.id, stage, actor, { createDrive: opts.createDrive });
        r.created.push(`Épisode avancé à « ${stage} »`);
      } else r.skipped.push("Épisode déjà à cette étape ou plus loin");
    }
    if (ep) {
      if (stageIndex(stage) >= stageIndex("montage")) await markEpisodeEventsDone(ep.id, ["tournage", "interview"]);
      await syncContactFromEpisode(ep.id, actor.id); // « publiée » ou « diffusion à terminer » selon les contenus
    }
  }
  const [after] = await db.select({ p: s.contacts.pipelineStatus }).from(s.contacts).where(eq(s.contacts.id, contactId));
  return { report: r, status: (after?.p ?? target) as PipelineStatus };
}

/**
 * Transitions automatiques liées au temps (sans tâche planifiée : exécutées à chaque ouverture du CRM et au passage du cron) :
 * contact envoyé depuis plus de 2 jours → en attente de réponse ; relance échue → relance à effectuer.
 */
export async function advanceTimedPipeline() {
  const today = todayISO();
  const twoDaysAgo = new Date(Date.now() - 2 * 864e5);
  const a = await db.update(s.contacts).set({ pipelineStatus: "en_attente_reponse", updatedAt: new Date() })
    .where(and(eq(s.contacts.pipelineStatus, "contact_envoye"), isNull(s.contacts.archivedAt), lt(s.contacts.lastContactAt, twoDaysAgo))).returning({ id: s.contacts.id });
  const b = await db.update(s.contacts).set({ pipelineStatus: "relance_a_effectuer", category: "a_relancer", updatedAt: new Date() })
    .where(and(sql`${s.contacts.pipelineStatus} in ('contact_envoye','en_attente_reponse')`, isNull(s.contacts.archivedAt), sql`${s.contacts.nextFollowupAt} is not null and ${s.contacts.nextFollowupAt} <= ${today}`)).returning({ id: s.contacts.id });
  return { enAttente: a.length, relances: b.length };
}
export { utcToParis };
