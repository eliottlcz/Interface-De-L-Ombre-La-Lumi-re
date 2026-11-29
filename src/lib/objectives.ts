import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { addDaysISO, todayISO } from "@/lib/dates";

export type ObjectiveContact = { id: string; name: string; profession: string | null; status: string };
export type ObjectiveView = {
  id: string; title: string; ownerId: string | null; ownerName: string | null; pendingOwnerEmail: string | null; target: number; period: string;
  today: number; reached: boolean; contactsToday: ObjectiveContact[];
  history: { day: string; count: number; reached: boolean }[]; streak: number; weekTotal: number;
};

/** Nouveaux invités démarchés par jour (Paris) pour une personne : premier échange « mail envoyé » de chaque fiche. */
async function countsByDay(ownerId: string, from: string, to: string) {
  const rows = await db.execute(sql`
    select (i.occurred_at at time zone 'Europe/Paris')::date::text as day, count(distinct i.contact_id)::int as n
    from contact_interactions i
    where i.type = 'mail_envoye' and i.user_id = ${ownerId}
      and (i.occurred_at at time zone 'Europe/Paris')::date between ${from}::date and ${to}::date
      and not exists (select 1 from contact_interactions j where j.contact_id = i.contact_id and j.type = 'mail_envoye' and j.occurred_at < i.occurred_at)
    group by 1`);
  return new Map((rows as unknown as { day: string; n: number }[]).map((r) => [r.day, r.n]));
}

async function contactsOn(ownerId: string, day: string): Promise<ObjectiveContact[]> {
  const rows = await db.execute(sql`
    select c.id, trim(c.first_name || ' ' || c.last_name) as name, c.profession, c.pipeline_status as status
    from contact_interactions i join contacts c on c.id = i.contact_id
    where i.type = 'mail_envoye' and i.user_id = ${ownerId} and (i.occurred_at at time zone 'Europe/Paris')::date = ${day}::date
      and not exists (select 1 from contact_interactions j where j.contact_id = i.contact_id and j.type = 'mail_envoye' and j.occurred_at < i.occurred_at)
    order by i.occurred_at`);
  return rows as unknown as ObjectiveContact[];
}

export async function loadObjectives(): Promise<ObjectiveView[]> {
  const objs = await db.execute(sql`select o.*, u.name as owner_name from objectives o left join users u on u.id = o.owner_id where o.active order by o.created_at`);
  const today = todayISO();
  const out: ObjectiveView[] = [];
  for (const o of objs as unknown as { id: string; title: string; owner_id: string | null; owner_name: string | null; pending_owner_email: string | null; target: number; period: string }[]) {
    const base = { id: o.id, title: o.title, ownerId: o.owner_id, ownerName: o.owner_name, pendingOwnerEmail: o.pending_owner_email, target: o.target, period: o.period };
    if (!o.owner_id) { out.push({ ...base, today: 0, reached: false, contactsToday: [], history: [], streak: 0, weekTotal: 0 }); continue; }
    const from = addDaysISO(today, -13);
    const map = await countsByDay(o.owner_id, from, today);
    const history = Array.from({ length: 14 }, (_, k) => { const day = addDaysISO(from, k); const count = map.get(day) ?? 0; return { day, count, reached: count >= o.target }; });
    const todayCount = map.get(today) ?? 0;
    // série en cours : jours consécutifs d'objectif atteint (aujourd'hui compte seulement s'il est atteint)
    let streak = 0; for (let k = 13; k >= 0; k--) { const h = history[k]; if (h.reached) streak++; else if (h.day === today) continue; else break; }
    const weekTotal = history.slice(-7).reduce((a, h) => a + h.count, 0);
    out.push({ ...base, today: todayCount, reached: todayCount >= o.target, contactsToday: await contactsOn(o.owner_id, today), history, streak, weekTotal });
  }
  return out;
}
