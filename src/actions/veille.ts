"use server";
import { and, eq, ilike, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/lib/db";
import { assertPermission } from "@/lib/auth/session";
import { run, userError } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { addDaysISO, parisToUtc, todayISO } from "@/lib/dates";
import { ACCRED_WORKFLOW_LABEL, dedupeKey, WATCH_CATEGORIES, WORKFLOW_LABEL, type WatchCategory } from "@/lib/veille-core";
import { runVeilleBatch } from "@/lib/veille";

const blank = (v: unknown) => (v === "" || v === undefined ? null : v);
const optStr = (n: number) => z.preprocess(blank, z.string().trim().max(n).nullable());
const optDate = z.preprocess(blank, z.iso.date().nullable());
const optUrl = z.preprocess(blank, z.url({ message: "Lien invalide" }).nullable());
const optBool = z.preprocess((v) => (v === "oui" ? true : v === "non" ? false : v === "" || v === undefined ? null : v), z.boolean().nullable());

const EventInput = z.object({
  title: z.string().trim().min(3, "Le nom de l'événement est obligatoire").max(300),
  scope: z.enum(["paris", "europe"]),
  category: z.enum(Object.keys(WATCH_CATEGORIES) as [WatchCategory, ...WatchCategory[]]).default("autre"),
  startsOn: z.iso.date({ message: "Date invalide" }),
  startsTime: z.preprocess(blank, z.string().regex(/^\d{2}:\d{2}$/, "Heure invalide (HH:MM)").nullable()),
  endsOn: optDate,
  venue: optStr(300), city: optStr(120), country: optStr(80), description: optStr(3000),
  priceText: optStr(200), isFree: optBool, accessConditions: optStr(1500), registrationRequired: optBool, registrationDeadline: optDate,
  websiteUrl: optUrl, ticketUrl: optUrl, peopleText: optStr(2000), sourceUrl: optUrl,
  priority: z.preprocess((v) => (v === "" || v === undefined || v === null ? null : Number(v)), z.number().int().min(1).max(4).nullable()),
  editorialInterest: optStr(1500), notes: optStr(5000),
  accreditationStatus: z.preprocess(blank, z.enum(["ouvert", "a_venir", "ferme", "indisponible"]).nullable()),
  pressContact: optStr(500), pressUrl: optUrl, pressDeadline: optDate, pressConditions: optStr(1500),
});
export type WatchEventInput = z.input<typeof EventInput>;

/** Ajout ou modification manuelle d'un événement (jamais écrasé par la recherche automatique pour son titre). */
export async function saveWatchEvent(id: string | null, input: WatchEventInput) {
  return run(async () => {
    const u = await assertPermission("idees.generer");
    const v = EventInput.parse(input);
    if (v.endsOn && v.endsOn < v.startsOn) userError("La date de fin précède la date de début.");
    const people = (v.peopleText ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => { const [name, role] = l.split(/\s*[—-]\s*/, 2); return { name: name.trim(), role: role?.trim() ?? null, status: "non_confirme" as const, sourceUrl: null }; });
    const sources = v.sourceUrl ? [{ title: new URL(v.sourceUrl).hostname, url: v.sourceUrl }] : [];
    const key = dedupeKey(v.title, v.startsOn, v.city);
    const common = { scope: v.scope, title: v.title, description: v.description, category: v.category, startsOn: v.startsOn, startsTime: v.startsTime, endsOn: v.endsOn, venue: v.venue, city: v.city, country: v.country,
      priceText: v.priceText, isFree: v.isFree, accessConditions: v.accessConditions, registrationRequired: v.registrationRequired, registrationDeadline: v.registrationDeadline,
      websiteUrl: v.websiteUrl, ticketUrl: v.ticketUrl, priority: v.priority, editorialInterest: v.editorialInterest, notes: v.notes,
      accreditationStatus: v.accreditationStatus, pressContact: v.pressContact, pressUrl: v.pressUrl, pressDeadline: v.pressDeadline, pressConditions: v.pressConditions, updatedAt: new Date() };
    let rid = id;
    if (id) {
      await db.update(s.watchEvents).set({ ...common, dedupeKey: key, ...(people.length ? { people } : {}) }).where(eq(s.watchEvents.id, id));
    } else {
      const rows = await db.insert(s.watchEvents).values({ ...common, dedupeKey: key, origin: "manuel", people, sources, createdBy: u.id }).onConflictDoNothing().returning({ id: s.watchEvents.id });
      if (!rows.length) userError("Cet événement existe déjà dans la veille (même nom, date et ville).");
      rid = rows[0].id;
    }
    await audit({ userId: u.id, action: id ? "veille.modification" : "veille.ajout", entityType: "watch_event", entityId: rid, summary: `Événement « ${v.title} »` });
    return { ok: true as const, data: rid!, message: id ? "Événement mis à jour" : "Événement ajouté à la veille" };
  });
}

const StatePatch = z.object({
  favorite: z.boolean().optional(),
  workflow: z.enum(["a_contacter", "a_organiser", "participation", "participe", "aucun"]).optional(),
  attendees: z.enum(["eliott", "arthur", "both", "aucun"]).optional(),
  notes: z.string().max(5000).nullable().optional(),
});
export async function updateWatchState(id: string, patch: z.input<typeof StatePatch>) {
  return run(async () => {
    const u = await assertPermission("idees.generer");
    const p = StatePatch.parse(patch);
    const set: Partial<typeof s.watchEvents.$inferInsert> = { updatedAt: new Date() };
    if (p.favorite !== undefined) set.favorite = p.favorite;
    if (p.workflow !== undefined) set.workflow = p.workflow === "aucun" ? null : p.workflow;
    if (p.attendees !== undefined) set.attendees = p.attendees === "aucun" ? null : p.attendees;
    if (p.notes !== undefined) set.notes = p.notes?.trim() || null;
    const [e] = await db.update(s.watchEvents).set(set).where(eq(s.watchEvents.id, id)).returning();
    if (!e) userError("Événement introuvable");
    if (p.workflow) await audit({ userId: u.id, action: "veille.statut", entityType: "watch_event", entityId: id, summary: `« ${e.title} » → ${p.workflow === "aucun" ? "aucun suivi" : WORKFLOW_LABEL[p.workflow]}` });
    return { ok: true as const, message: "Enregistré" };
  });
}

export async function deleteWatchEvent(id: string) {
  return run(async () => {
    const u = await assertPermission("idees.generer");
    const [e] = await db.delete(s.watchEvents).where(eq(s.watchEvents.id, id)).returning();
    if (!e) userError("Événement introuvable");
    await audit({ userId: u.id, action: "veille.suppression", entityType: "watch_event", entityId: id, summary: `Événement « ${e.title} » supprimé de la veille`, sensitive: true });
    return { ok: true as const, message: "Événement supprimé" };
  });
}

async function userIdsFor(attendees: "eliott" | "arthur" | "both" | null) {
  if (!attendees || attendees === "both") return null;
  const [u] = await db.select({ id: s.users.id }).from(s.users).where(and(ilike(s.users.name, `${attendees}%`), eq(s.users.active, true))).limit(1);
  return u?.id ?? null;
}
const place = (e: { venue: string | null; city: string | null; country: string | null }) => [e.venue, e.city, e.country].filter(Boolean).join(", ");

/** Ajoute l'événement au calendrier éditorial (une seule fois : l'action est idempotente). */
export async function addWatchToCalendar(id: string) {
  return run(async () => {
    const u = await assertPermission("calendrier.modifier");
    const [e] = await db.select().from(s.watchEvents).where(eq(s.watchEvents.id, id));
    if (!e) userError("Événement introuvable");
    if (e.calendarEventId) return { ok: true as const, message: "Déjà au calendrier" };
    const assignee = await userIdsFor(e.attendees);
    const timed = Boolean(e.startsTime) && e.scope === "paris"; // l'heure d'un événement à l'étranger est locale : elle est notée, pas convertie
    const startsAt = timed ? parisToUtc(e.startsOn, e.startsTime!) : parisToUtc(e.startsOn);
    const notes = [e.description, e.startsTime && !timed ? `Heure locale : ${e.startsTime}` : null, e.websiteUrl ? `Site : ${e.websiteUrl}` : null, e.ticketUrl ? `Billetterie : ${e.ticketUrl}` : null, e.notes].filter(Boolean).join("\n");
    const [ev] = await db.insert(s.events).values({ title: `Veille — ${e.title}`, type: "autre", startsAt, allDay: !timed, assigneeId: assignee, shared: e.attendees === "both" || !e.attendees,
      location: place(e) || null, notes: notes || null, automationKey: `veille:${e.id}`, createdBy: u.id }).onConflictDoNothing().returning({ id: s.events.id });
    const calId = ev?.id ?? (await db.select({ id: s.events.id }).from(s.events).where(eq(s.events.automationKey, `veille:${e.id}`)))[0]?.id;
    await db.update(s.watchEvents).set({ calendarEventId: calId ?? null, updatedAt: new Date() }).where(eq(s.watchEvents.id, id));
    await audit({ userId: u.id, action: "veille.calendrier", entityType: "watch_event", entityId: id, summary: `« ${e.title} » ajouté au calendrier` });
    return { ok: true as const, message: "Ajouté au calendrier éditorial" };
  });
}

/** Crée une mission liée à l'événement (préparation par défaut). */
export async function createWatchTask(id: string, input: { title?: string; dueDate?: string }) {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const [e] = await db.select().from(s.watchEvents).where(eq(s.watchEvents.id, id));
    if (!e) userError("Événement introuvable");
    const title = (input.title?.trim() || `Préparer : ${e.title}`).slice(0, 300);
    const today = todayISO();
    const due = input.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) ? input.dueDate : (addDaysISO(e.startsOn, -1) >= today ? addDaysISO(e.startsOn, -1) : e.startsOn >= today ? e.startsOn : null);
    const assignee = await userIdsFor(e.attendees);
    const description = [`Événement : ${e.title} — ${e.startsOn}${e.startsTime ? ` ${e.startsTime}` : ""} — ${place(e)}`, e.recommendation, e.websiteUrl ? `Site : ${e.websiteUrl}` : null, e.registrationDeadline ? `Inscription avant le ${e.registrationDeadline}` : null, `Fiche : /veille?fiche=${e.id}`].filter(Boolean).join("\n");
    const [t] = await db.insert(s.tasks).values({ title, description, assigneeId: assignee, createdBy: u.id, dueDate: due, priority: e.priority && e.priority <= 2 ? "haute" : "normale" }).returning({ id: s.tasks.id });
    await db.insert(s.watchLinks).values({ eventId: id, kind: "tache", refId: t.id, label: title }).onConflictDoNothing();
    await audit({ userId: u.id, action: "veille.mission", entityType: "watch_event", entityId: id, summary: `Mission « ${title} » créée depuis la veille` });
    return { ok: true as const, data: t.id, message: "Mission créée (voir Mes missions)" };
  });
}

/** Crée (sans doublon) une opportunité d'interview dans le CRM à partir d'une personnalité identifiée. */
export async function createWatchOpportunity(id: string, person: { name: string; role?: string | null }) {
  return run(async () => {
    const u = await assertPermission("crm.modifier");
    const [e] = await db.select().from(s.watchEvents).where(eq(s.watchEvents.id, id));
    if (!e) userError("Événement introuvable");
    const name = person.name.trim().replace(/\s+/g, " ");
    if (name.length < 2) userError("Nom de la personnalité manquant.");
    const parts = name.split(" "); const first = parts[0]; const last = parts.slice(1).join(" ");
    const [ex] = await db.select({ id: s.contacts.id }).from(s.contacts).where(and(sql`lower(${s.contacts.firstName}) = ${first.toLowerCase()}`, sql`lower(${s.contacts.lastName}) = ${last.toLowerCase()}`)).limit(1);
    let contactId = ex?.id; let created = false;
    const note = `Identifié(e) via la veille : ${e.title} (${e.startsOn}, ${[e.city, e.country].filter(Boolean).join(", ")}).${person.role ? ` ${person.role}.` : ""}`;
    if (!contactId) {
      const [c] = await db.insert(s.contacts).values({ firstName: first, lastName: last, profession: person.role ?? null, ownerId: u.id, createdBy: u.id, pipelineStatus: "a_demarcher", category: "a_contacter",
        whyInteresting: e.editorialInterest ?? e.interviewOpportunities ?? null, notes: note }).returning({ id: s.contacts.id });
      contactId = c.id; created = true;
      await db.insert(s.contactInteractions).values({ contactId, userId: u.id, type: "note", subject: "Opportunité identifiée par la veille", body: note });
    } else {
      await db.insert(s.contactInteractions).values({ contactId, userId: u.id, type: "note", subject: "Rencontre possible (veille)", body: note });
    }
    await db.insert(s.watchLinks).values({ eventId: id, kind: "opportunite_crm", refId: contactId, label: name }).onConflictDoNothing();
    await audit({ userId: u.id, action: "veille.opportunite_crm", entityType: "contact", entityId: contactId, summary: `${name} ${created ? "ajouté(e) au CRM" : "déjà au CRM, lié(e)"} depuis la veille` });
    return { ok: true as const, data: contactId, message: created ? `${name} ajouté(e) au CRM (À démarcher)` : `${name} est déjà dans le CRM : fiche liée` };
  });
}

export async function addWatchMetContact(id: string, contactId: string) {
  return run(async () => {
    const u = await assertPermission("idees.generer");
    const [c] = await db.select({ f: s.contacts.firstName, l: s.contacts.lastName }).from(s.contacts).where(eq(s.contacts.id, contactId));
    if (!c) userError("Contact introuvable");
    await db.insert(s.watchLinks).values({ eventId: id, kind: "contact_rencontre", refId: contactId, label: `${c.f} ${c.l}`.trim() }).onConflictDoNothing();
    await audit({ userId: u.id, action: "veille.contact", entityType: "watch_event", entityId: id, summary: `Contact rencontré : ${c.f} ${c.l}` });
    return { ok: true as const, message: "Contact ajouté à l'événement" };
  });
}
export async function removeWatchLink(id: string, kind: "tache" | "contact_rencontre" | "opportunite_crm", refId: string) {
  return run(async () => {
    await assertPermission("idees.generer");
    await db.delete(s.watchLinks).where(and(eq(s.watchLinks.eventId, id), eq(s.watchLinks.kind, kind), eq(s.watchLinks.refId, refId)));
    return { ok: true as const, message: "Lien retiré" };
  });
}

/** Actualise immédiatement le flux officiel de la Ville de Paris (sans IA) — le même lot tourne seul chaque matin. */
export async function runVeilleNow() {
  return run(async () => {
    const u = await assertPermission("idees.generer");
    const r = await runVeilleBatch({ trigger: "manuel" });
    await audit({ userId: u.id, action: "veille.actualisation", summary: r.message });
    if (r.status === "erreur") userError(r.message);
    return { ok: true as const, message: r.message };
  });
}

const AccredPatch = z.object({
  workflow: z.enum(["a_contacter", "demande_envoyee", "en_attente", "acceptee", "refusee", "aucun"]),
});
/** Suivi de la demande d'accréditation presse. */
export async function setAccreditationWorkflow(id: string, workflow: z.input<typeof AccredPatch>["workflow"]) {
  return run(async () => {
    const u = await assertPermission("idees.generer");
    const p = AccredPatch.parse({ workflow });
    const [e] = await db.update(s.watchEvents).set({ accreditationWorkflow: p.workflow === "aucun" ? null : p.workflow, updatedAt: new Date() }).where(eq(s.watchEvents.id, id)).returning();
    if (!e) userError("Événement introuvable");
    await audit({ userId: u.id, action: "veille.accreditation", entityType: "watch_event", entityId: id, summary: `Accréditation « ${e.title} » → ${p.workflow === "aucun" ? "aucun suivi" : ACCRED_WORKFLOW_LABEL[p.workflow]}` });
    return { ok: true as const, message: "Suivi de l'accréditation enregistré" };
  });
}
