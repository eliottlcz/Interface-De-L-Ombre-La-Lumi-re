import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { notify } from "@/lib/notify";

/**
 * Éléments préparés pour une personne dont le compte n'existait pas encore (tâches, événements, contenus, objectifs) :
 * ils lui sont attribués automatiquement à la création de son compte.
 */
export async function claimPendingForUser(userId: string, email: string) {
  const e = email.trim().toLowerCase();
  const t = await db.execute(sql`update tasks set assignee_id = ${userId}, pending_owner_email = null, updated_at = now() where lower(pending_owner_email) = ${e} returning id`);
  const ev = await db.execute(sql`update events set assignee_id = ${userId}, pending_owner_email = null, updated_at = now() where lower(pending_owner_email) = ${e} returning id`);
  const c = await db.execute(sql`update contents set owner_id = ${userId}, pending_owner_email = null, updated_at = now() where lower(pending_owner_email) = ${e} returning id`);
  const o = await db.execute(sql`update objectives set owner_id = ${userId}, pending_owner_email = null where lower(pending_owner_email) = ${e} returning id`);
  const n = { taches: t.length, evenements: ev.length, contenus: c.length, objectifs: o.length };
  const total = n.taches + n.evenements + n.contenus + n.objectifs;
  if (total > 0) await notify({ userIds: [userId], type: "bienvenue", title: "Votre espace est prêt", body: `${n.taches} tâche(s), ${n.evenements} rendez-vous, ${n.contenus} contenu(s) vous attendent.`, link: "/missions" });
  return n;
}
