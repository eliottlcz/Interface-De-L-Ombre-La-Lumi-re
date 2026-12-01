import "server-only";
import { and, eq, gte, isNotNull, isNull, lte, or } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { parisToUtc, utcToParis } from "@/lib/dates";
import { weeklyDates } from "@/lib/recurrence";

export type AgendaEvent = {
  id: string; eventId: string; title: string; type: string; date: string; time: string | null; endTime: string | null; allDay: boolean;
  ownerId: string | null; ownerName: string | null; shared: boolean; done: boolean; notes: string | null; location: string | null; recurring: boolean; createdById: string | null;
};

/** Événements du calendrier (récurrences hebdomadaires déployées) entre deux dates (AAAA-MM-JJ). Propriétaire = responsable, à défaut le créateur. */
export async function loadAgendaEvents(from: string, to: string): Promise<AgendaEvent[]> {
  const rows = await db.select({ e: s.events, owner: s.users.name }).from(s.events).leftJoin(s.users, eq(s.users.id, s.events.assigneeId))
    .where(or(and(isNull(s.events.rrule), gte(s.events.startsAt, parisToUtc(from)), lte(s.events.startsAt, parisToUtc(to))), and(isNotNull(s.events.rrule), lte(s.events.startsAt, parisToUtc(to)))));
  const out: AgendaEvent[] = [];
  for (const { e, owner } of rows) {
    const p = utcToParis(e.startsAt);
    const base = { eventId: e.id, title: e.title, type: e.type, time: e.allDay ? null : p.time, endTime: e.endsAt && !e.allDay ? utcToParis(e.endsAt).time : null, allDay: e.allDay,
      ownerId: e.assigneeId ?? e.createdBy, ownerName: owner, shared: e.shared, notes: e.notes, location: e.location, createdById: e.createdBy };
    if (!e.rrule) out.push({ ...base, id: e.id, date: p.date, done: e.done, recurring: false });
    else for (const date of weeklyDates(p.date, e.rrule, from, to)) out.push({ ...base, id: `${e.id}~${date}`, date, done: e.done && date === p.date, recurring: true });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
}
