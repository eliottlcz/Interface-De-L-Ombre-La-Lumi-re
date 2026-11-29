import { db, schema as s } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { buildIcs } from "@/lib/recurrence";

/** Export .ics du calendrier (importable dans Apple Calendrier / Google Agenda). Réservé aux comptes connectés. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user, "calendrier.voir")) return new Response("Non autorisé", { status: 401 });
  const rows = await db.select().from(s.events);
  const ics = buildIcs(rows.map((e) => ({ uid: e.id, title: e.title, start: e.startsAt, end: e.endsAt, allDay: e.allDay, description: e.notes, location: e.location, rrule: e.rrule })));
  return new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="de-lombre-a-la-lumiere.ics"', "cache-control": "no-store" } });
}
