import { desc, eq, gte, ne, and, inArray, sql } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { db, schema as s } from "@/lib/db";
import { addDaysISO, todayISO } from "@/lib/dates";
import { listContactOptions } from "@/lib/queries";
import { VeilleView, type WatchRow } from "./veille-view";

export const metadata = { title: "Veille & opportunités" };
export const maxDuration = 120; // l'actualisation immédiate lit le flux officiel de la Ville de Paris

export default async function VeillePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePagePermission("idees.voir");
  const sp = await searchParams;
  const today = todayISO();
  const [rows, runs, contacts] = await Promise.all([
    db.select().from(s.watchEvents).where(gte(s.watchEvents.startsOn, addDaysISO(today, -45))).orderBy(s.watchEvents.startsOn).limit(1500),
    db.select().from(s.watchRuns).orderBy(desc(s.watchRuns.startedAt)).limit(12),
    listContactOptions(),
  ]);
  const links = rows.length ? await db.select().from(s.watchLinks).where(inArray(s.watchLinks.eventId, rows.map((r) => r.id))) : [];
  const events: WatchRow[] = rows.map((r) => ({
    id: r.id, scope: r.scope, title: r.title, description: r.description, category: r.category, startsOn: r.startsOn, startsTime: r.startsTime, endsOn: r.endsOn,
    venue: r.venue, city: r.city, country: r.country, priceText: r.priceText, isFree: r.isFree, accessConditions: r.accessConditions,
    registrationRequired: r.registrationRequired, registrationDeadline: r.registrationDeadline, websiteUrl: r.websiteUrl, ticketUrl: r.ticketUrl,
    sources: r.sources, people: r.people, editorialInterest: r.editorialInterest, interviewOpportunities: r.interviewOpportunities, networkingPotential: r.networkingPotential,
    partnershipPotential: r.partnershipPotential, scores: r.scores, priority: r.priority, priorityReason: r.priorityReason, recommendation: r.recommendation,
    opportunityTypes: r.opportunityTypes, status: r.status, statusNote: r.statusNote, origin: r.origin, linkOk: r.linkOk, favorite: r.favorite, workflow: r.workflow,
    attendees: r.attendees, notes: r.notes, accreditationStatus: r.accreditationStatus, pressContact: r.pressContact, pressUrl: r.pressUrl, pressDeadline: r.pressDeadline, pressConditions: r.pressConditions, accreditationWorkflow: r.accreditationWorkflow, calendarEventId: r.calendarEventId, lastCheckedAt: r.lastCheckedAt.toISOString(),
    links: links.filter((l) => l.eventId === r.id).map((l) => ({ kind: l.kind, refId: l.refId, label: l.label })),
  }));
  const lastOk = runs.find((r) => r.status === "succes");
  return <VeilleView events={events} today={today} contacts={contacts} openId={sp.fiche ?? null}
    canEdit={can(user, "idees.generer")} canCalendar={can(user, "calendrier.modifier")} canTask={can(user, "taches.modifier")} canCrm={can(user, "crm.modifier")}
    runs={runs.map((r) => ({ id: r.id, job: r.jobKey, trigger: r.trigger, status: r.status, message: r.message, at: r.startedAt.toISOString() }))}
    lastSuccessAt={lastOk?.startedAt.toISOString() ?? null} />;
}
