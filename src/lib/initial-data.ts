import "server-only";
import { and, eq, ilike, sql } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { setContactPipeline } from "@/lib/pipeline-sync";
import { syncContactFromEpisode } from "@/lib/pipeline-core";
import { weeklyRule } from "@/lib/recurrence";
import type { PipelineStatus } from "@/lib/labels";
import { DEMARCHAGE_KEY, importDemarchage } from "@/lib/import-demarchage";
import { REFONTE_KEY, ensureFinanceDocs, importRefonte } from "@/lib/import-refonte";

/**
 * Données initiales de la mise à jour du 29/11/2026 : uniquement des faits communiqués par l'équipe.
 * Idempotent : chaque élément est identifié par une clé (automationKey, nom) et n'est jamais créé deux fois.
 * Les inconnues (montants, dates de tournage, heures) restent vides ou « en attente » : rien n'est inventé.
 */
export const INITIAL_KEY = "mise-a-jour-2026-11-29";
let done = false;

type Actor = { id: string; name: string };
const paris = (iso: string) => new Date(iso);

async function findUser(like: string) {
  const [u] = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email }).from(s.users).where(ilike(s.users.name, `${like}%`)).limit(1);
  return u ?? null;
}

async function ensureContact(v: { first: string; last: string; profession?: string; status: PipelineStatus; ownerId: string; notes?: string; lastContactAt?: Date; nextFollowupAt?: string; sentAt?: Date; sentNote?: string }) {
  const [ex] = await db.select().from(s.contacts).where(and(sql`lower(${s.contacts.firstName}) = ${v.first.toLowerCase()}`, sql`lower(${s.contacts.lastName}) = ${v.last.toLowerCase()}`));
  if (ex) return { id: ex.id, created: false };
  const [c] = await db.insert(s.contacts).values({
    firstName: v.first, lastName: v.last, profession: v.profession ?? null, ownerId: v.ownerId, createdBy: v.ownerId, notes: v.notes ?? null,
    pipelineStatus: v.status, category: v.status === "a_demarcher" ? "a_contacter" : "mail_envoye", responseReceived: false,
    lastContactAt: v.lastContactAt ?? null, nextFollowupAt: v.nextFollowupAt ?? null,
  }).returning({ id: s.contacts.id });
  if (v.sentAt) await db.insert(s.contactInteractions).values({ contactId: c.id, userId: v.ownerId, type: "mail_envoye", subject: "Premier contact", occurredAt: v.sentAt });
  else if (v.sentNote) await db.insert(s.contactInteractions).values({ contactId: c.id, userId: v.ownerId, type: "note", subject: v.sentNote });
  return { id: c.id, created: true };
}

async function ensureTask(key: string, v: Partial<typeof s.tasks.$inferInsert> & { title: string }) {
  const rows = await db.insert(s.tasks).values({ ...v, automationKey: key }).onConflictDoNothing().returning({ id: s.tasks.id });
  if (rows.length) return rows[0].id;
  const [ex] = await db.select({ id: s.tasks.id }).from(s.tasks).where(eq(s.tasks.automationKey, key));
  return ex.id;
}

export async function applyInitialData(actor: Actor) {
  const report: string[] = [];
  const eliott = (await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.id, actor.id)))[0];
  if (!eliott) return report;
  const arthurUser = await findUser("Arthur");
  const [pend] = arthurUser ? [null] : await db.select({ email: s.authTokens.email }).from(s.authTokens).where(ilike(s.authTokens.name, "Arthur%")).limit(1);
  const arthur = { id: arthurUser?.id ?? null, pending: arthurUser ? null : pend?.email ?? "arthur.pomarede@gmail.com" };
  const aOwner = { assigneeId: arthur.id, pendingOwnerEmail: arthur.pending };

  /* 1. Invités du CRM */
  const joanne = await ensureContact({ first: "Joanne", last: "Bell", status: "a_demarcher", ownerId: actor.id, notes: "Interview réalisée, montage terminé. Publiée sur YouTube le samedi 28 novembre 2026 (soirée) ; diffusion sur les autres plateformes à terminer." });
  const jm = await ensureContact({ first: "Jean-Michel", last: "Fauvergue", status: "a_demarcher", ownerId: actor.id, notes: "Interview confirmée : mercredi 9 décembre 2026 à 10h30." });
  const mailDay = paris("2026-11-26T11:00:00Z");
  await ensureContact({ first: "Théodore", last: "Bonnet", profession: "Réalisateur de Squeezie", status: "en_attente_reponse", ownerId: actor.id, lastContactAt: mailDay, nextFollowupAt: "2026-12-03", sentAt: mailDay, notes: "Mail envoyé le jeudi 26 novembre 2026. Aucune réponse pour le moment." });
  await ensureContact({ first: "Raphaël", last: "Jouzeau", profession: "Réalisateur — « Les Belles Cicatrices »", status: "en_attente_reponse", ownerId: actor.id, lastContactAt: mailDay, nextFollowupAt: "2026-12-03", sentAt: mailDay, notes: "Mail envoyé le jeudi 26 novembre 2026. Aucune réponse pour le moment." });
  await ensureContact({ first: "Michel", last: "Ocelot", status: "en_attente_reponse", ownerId: actor.id, sentNote: "Mail envoyé (date exacte non précisée). Aucune réponse pour le moment.", notes: "Mail envoyé, aucune réponse pour le moment." });
  report.push("Invités : Joanne Bell, Jean-Michel Fauvergue, Théodore Bonnet, Raphaël Jouzeau, Michel Ocelot");

  /* 2. Joanne Bell : épisode publié sur YouTube, diffusion ailleurs à terminer */
  const [jContact] = await db.select().from(s.contacts).where(eq(s.contacts.id, joanne.id));
  if (jContact.pipelineStatus === "a_demarcher") {
    await setContactPipeline(joanne.id, "diffusion_a_terminer", actor, { historical: true, episodeTitle: "Joanne Bell" });
  }
  const [jEp] = await db.select().from(s.episodes).where(eq(s.episodes.contactId, joanne.id));
  if (jEp) {
    const pubAt = paris("2026-11-28T18:00:00Z");
    await db.update(s.episodes).set({ publishedAt: jEp.publishedAt ?? pubAt, updatedAt: new Date() }).where(eq(s.episodes.id, jEp.id));
    const have = await db.select({ t: s.contents.title }).from(s.contents).where(eq(s.contents.episodeId, jEp.id));
    const has = (t: string) => have.some((h) => h.t === t);
    const mk = async (v: typeof s.contents.$inferInsert) => { if (!has(v.title)) { await db.insert(s.contents).values(v); report.push(`Contenu : ${v.title}`); } };
    await mk({ episodeId: jEp.id, kind: "youtube_complet", title: "Joanne Bell — épisode complet (YouTube)", platform: "YouTube", ownerId: actor.id, status: "publie", plannedDate: "2026-11-28", publishedAt: pubAt });
    for (const [i, d] of [["1", "2026-11-28"], ["2", "2026-11-28"], ["3", "2026-11-28"], ["4", "2026-11-29"], ["5", "2026-11-29"]] as const)
      await mk({ episodeId: jEp.id, kind: "reel", title: `Joanne Bell — Reel ${i}`, platform: "Instagram", status: "a_publier", plannedDate: d, ...(arthur.id ? { ownerId: arthur.id } : { pendingOwnerEmail: arthur.pending }) });
    await mk({ episodeId: jEp.id, kind: "audio", title: "Joanne Bell — épisode audio (Spotify / Apple Podcasts / Deezer)", platform: "Podcast", ownerId: actor.id, status: "a_publier" });
    const [yt] = await db.select().from(s.contents).where(and(eq(s.contents.episodeId, jEp.id), eq(s.contents.kind, "youtube_complet")));
    await db.insert(s.events).values({ title: "Publication YouTube — Joanne Bell", type: "pub_youtube", startsAt: paris("2026-11-28T18:00:00Z"), allDay: true, assigneeId: actor.id, contactId: joanne.id, episodeId: jEp.id, contentId: yt?.id ?? null, done: true, notes: "Publié en soirée.", automationKey: "init:joanne:pub-youtube", createdBy: actor.id }).onConflictDoNothing();
    await syncContactFromEpisode(jEp.id, actor.id);
  }

  /* 3. Jean-Michel Fauvergue : interview confirmée le 9 décembre 2026 à 10h30 (Paris) */
  const [jmContact] = await db.select().from(s.contacts).where(eq(s.contacts.id, jm.id));
  if (jmContact.pipelineStatus === "a_demarcher") {
    await setContactPipeline(jm.id, "interview_confirmee", actor, { shootDate: paris("2026-12-09T09:30:00Z"), producerId: actor.id, createDrive: false });
    report.push("Jean-Michel Fauvergue : épisode, interview du 09/12 10h30, tâches de préparation");
  }

  /* 4. Missions */
  await ensureTask("init:eliott:demarchage-quotidien", { title: "Démarcher au moins 2 nouveaux invités", description: "Mission récurrente : objectif de 2 nouveaux invités démarchés chaque jour.", assigneeId: actor.id, createdBy: actor.id, dueDate: "2026-11-29", recurrence: "daily", priority: "haute" });
  await ensureTask("init:eliott:gaite-lyrique", { title: "Contacter la Gaîté Lyrique", assigneeId: actor.id, createdBy: actor.id, priority: "normale" });
  await ensureTask("init:arthur:reels-29-nov", { title: "Publier les 2 Reels prévus aujourd'hui, dimanche 29 novembre", assigneeId: arthur.id, pendingOwnerEmail: arthur.pending, createdBy: actor.id, dueDate: "2026-11-29", priority: "haute", episodeId: jEp?.id ?? null, contactId: joanne.id });
  const hasObj = await db.select({ id: s.objectives.id }).from(s.objectives).where(eq(s.objectives.automationKey, "init:eliott:objectif-2-par-jour"));
  if (!hasObj.length) await db.insert(s.objectives).values({ title: "Démarcher 2 nouveaux invités par jour", ownerId: actor.id, metric: "nouveaux_contacts", target: 2, period: "jour", createdBy: actor.id, automationKey: "init:eliott:objectif-2-par-jour" });

  /* 5. Projets « En commun » + rappels persistants */
  const projects: { key: string; title: string; steps: string[] }[] = [
    { key: "societe", title: "Créer la société", steps: ["Choisir la forme juridique", "Rédiger et valider les statuts", "Immatriculer la société", "Ouvrir le compte bancaire de la société", "Validation finale par Eliott et Arthur"] },
    { key: "apple", title: "Créer les comptes Apple Podcasts", steps: ["Créer l'identifiant et le compte Apple Podcasts Connect", "Soumettre le flux RSS du podcast", "Vérifier la publication", "Validation par Eliott et Arthur"] },
    { key: "deezer", title: "Créer les comptes Deezer", steps: ["Créer le compte Deezer pour les créateurs", "Soumettre le podcast", "Vérifier la publication", "Validation par Eliott et Arthur"] },
    { key: "communication", title: "Préparer la stratégie de communication et de lancement", steps: ["Définir les objectifs et les cibles", "Établir le calendrier de lancement", "Planifier les contenus par plateforme", "Répartir les responsabilités", "Validation par Eliott et Arthur"] },
  ];
  for (const p of projects) {
    const pid = await ensureTask(`init:projet:${p.key}`, { title: p.title, isProject: true, assigneeId: null, createdBy: actor.id, priority: "haute" });
    for (const [i, st] of p.steps.entries()) await ensureTask(`init:projet:${p.key}:${i + 1}`, { title: st, parentId: pid, assigneeId: null, createdBy: actor.id });
    await ensureTask(`init:rappel:${p.key}`, { title: p.title, kind: "rappel", assigneeId: null, createdBy: actor.id, priority: "haute", description: "Rappel persistant : reste visible jusqu'à validation." });
  }
  report.push("Missions, projets communs et rappels");

  /* 6. Finances : tournage Joanne Bell — montants non communiqués → en attente */
  if (jEp) {
    for (const [i, v] of [["studio", "Joanne Bell — frais de studio (tournage)"], ["prestataire", "Joanne Bell — coût Arthur (tournage)"]] as const) {
      const [ex] = await db.select({ id: s.transactions.id }).from(s.transactions).where(and(eq(s.transactions.episodeId, jEp.id), eq(s.transactions.description, v)));
      if (!ex) await db.insert(s.transactions).values({ type: "depense", date: null, amountCents: null, amountPending: true, paidBy: null, forWhom: "commun", eliottSharePct: 50, category: i, description: v, episodeId: jEp.id, status: "a_regler", createdBy: actor.id });
    }
    report.push("Finances : 2 lignes Joanne Bell (montants en attente)");
  }

  /* 7. Point hebdomadaire (dimanche, heure à fixer ensemble) */
  await db.insert(s.events).values({
    title: "POINT HEBDOMADAIRE – DE L'OMBRE À LA LUMIÈRE", type: "autre", startsAt: paris("2026-12-06T11:00:00Z"), allDay: true, shared: true, rrule: weeklyRule(0), assigneeId: actor.id, createdBy: actor.id,
    automationKey: "init:point-hebdo",
    notes: "Chaque dimanche — heure à fixer ensemble selon les disponibilités.\nOrdre du jour :\n• Bilan de la semaine écoulée\n• Contenus publiés et statistiques\n• Invités : avancement du CRM et relances\n• Productions en cours (tournage, montage)\n• Finances et dépenses\n• Projets communs (société, Apple Podcasts, Deezer, communication)\n• Missions de chacun pour la semaine suivante",
  }).onConflictDoNothing();
  report.push("Point hebdomadaire récurrent (dimanche)");
  return report;
}

/** Réserve un lot : une seule instance, même si plusieurs pages se chargent en parallèle, applique un lot de données. */
async function claim(key: string) {
  const r = await db.insert(s.dataImports).values({ key, report: { statut: "en_cours" } }).onConflictDoNothing().returning({ k: s.dataImports.key });
  return r.length > 0;
}
async function runBatch(key: string, fn: () => Promise<Record<string, unknown>>) {
  if (!(await claim(key))) return; // déjà appliqué ou en cours
  try {
    const report = await fn();
    await db.update(s.dataImports).set({ report }).where(eq(s.dataImports.key, key));
  } catch (e) {
    await db.delete(s.dataImports).where(eq(s.dataImports.key, key)); // échec : le lot sera retenté (les imports sont idempotents)
    throw e;
  }
}

let inflight: Promise<void> | null = null;
/** Applique une seule fois chaque lot de données initiales ; appelée par un administrateur connecté. */
export function ensureInitialData(actor: Actor): Promise<void> {
  if (done) return Promise.resolve();
  inflight ??= (async () => {
    await runBatch(INITIAL_KEY, async () => ({ lignes: await applyInitialData(actor) }));
    await runBatch(DEMARCHAGE_KEY, async () => ({ ...(await importDemarchage(actor.id)) }));
    await runBatch(REFONTE_KEY, async () => importRefonte());
    await ensureFinanceDocs(actor.id);
    done = true;
  })().finally(() => { inflight = null; });
  return inflight;
}
