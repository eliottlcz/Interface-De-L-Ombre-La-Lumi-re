"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/lib/db";
import { assertPermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { run, userError } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { nextOccurrence, type TaskRecurrence } from "@/lib/recurrence";
import { todayISO } from "@/lib/dates";

const optUuid = z.preprocess((v) => (v === "" || v === "commune" ? null : v), z.uuid().nullable().optional());
const optDate = z.preprocess((v) => (v === "" ? null : v), z.iso.date().nullable().optional());

const TaskInput = z.object({
  title: z.string().trim().min(1, "Le titre est obligatoire").max(300),
  description: z.string().max(20000).optional().nullable(),
  assigneeId: optUuid,
  priority: z.enum(["basse", "normale", "haute", "urgente"]).default("normale"),
  status: z.enum(["a_faire", "en_cours", "en_attente", "termine"]).default("a_faire"),
  dueDate: optDate,
  contactId: optUuid,
  episodeId: optUuid,
  kind: z.enum(["tache", "rappel"]).default("tache"),
  recurrence: z.enum(["none", "daily", "weekdays", "weekly", "monthly"]).default("none"),
  parentId: optUuid,
});
export type TaskInputT = z.input<typeof TaskInput>;

export async function createTask(input: TaskInputT) {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const v = TaskInput.parse(input);
    const [t] = await db.insert(s.tasks).values({ ...v, createdBy: u.id, completedAt: v.status === "termine" ? new Date() : null }).returning();
    await audit({ userId: u.id, action: "tache.creation", entityType: "task", entityId: t.id, summary: `Tâche « ${t.title} » créée` });
    if (t.assigneeId && t.assigneeId !== u.id)
      await notify({ userIds: [t.assigneeId], type: "tache_attribuee", title: `${u.name} vous a attribué une tâche`, body: t.title, link: `/missions?tache=${t.id}`, actorId: u.id });
    return { ok: true as const, data: t.id, message: "Tâche créée" };
  });
}

export async function updateTask(id: string, input: TaskInputT) {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const v = TaskInput.parse(input);
    const [before] = await db.select().from(s.tasks).where(eq(s.tasks.id, id));
    if (!before) userError("Tâche introuvable");
    const completedAt = v.status === "termine" ? before.completedAt ?? new Date() : null;
    const [t] = await db.update(s.tasks).set({ ...v, completedAt, updatedAt: new Date() }).where(eq(s.tasks.id, id)).returning();
    await audit({ userId: u.id, action: "tache.modification", entityType: "task", entityId: id, summary: `Tâche « ${t.title} » modifiée` });
    if (t.assigneeId && t.assigneeId !== before.assigneeId && t.assigneeId !== u.id)
      await notify({ userIds: [t.assigneeId], type: "tache_attribuee", title: `${u.name} vous a attribué une tâche`, body: t.title, link: `/missions?tache=${t.id}`, actorId: u.id });
    if (t.status === "termine" && before.status !== "termine") await notifyDone(t, u);
    else if (t.parentId) await syncProject(t.parentId);
    return { ok: true as const, message: "Tâche enregistrée" };
  });
}

async function notifyDone(t: typeof s.tasks.$inferSelect, u: { id: string; name: string }) {
  await notify({ userIds: [t.createdBy, t.assigneeId], type: "tache_terminee", title: `${u.name} a terminé une tâche`, body: t.title, link: `/missions?tache=${t.id}`, actorId: u.id });
  await afterTaskChange(t, true);
}

/** Étape d'un projet commun : l'état du projet suit ses étapes (terminé quand toutes le sont, rouvert sinon). */
async function syncProject(parentId: string) {
  const steps = await db.select({ status: s.tasks.status }).from(s.tasks).where(eq(s.tasks.parentId, parentId));
  if (!steps.length) return;
  const allDone = steps.every((x) => x.status === "termine");
  const [p] = await db.select().from(s.tasks).where(eq(s.tasks.id, parentId));
  if (!p) return;
  if (allDone && p.status !== "termine") await db.update(s.tasks).set({ status: "termine", completedAt: new Date(), updatedAt: new Date() }).where(eq(s.tasks.id, parentId));
  else if (!allDone && p.status === "termine") await db.update(s.tasks).set({ status: "en_cours", completedAt: null, updatedAt: new Date() }).where(eq(s.tasks.id, parentId));
  else if (!allDone && steps.some((x) => x.status !== "a_faire") && p.status === "a_faire") await db.update(s.tasks).set({ status: "en_cours", updatedAt: new Date() }).where(eq(s.tasks.id, parentId));
}

/** Effets d'un changement d'état : occurrence suivante d'une tâche récurrente, avancement du projet. */
async function afterTaskChange(t: typeof s.tasks.$inferSelect, completedNow: boolean) {
  if (t.parentId) await syncProject(t.parentId);
  if (completedNow && t.recurrence !== "none") {
    const base = t.dueDate && t.dueDate >= todayISO() ? t.dueDate : todayISO();
    const next = nextOccurrence(base, t.recurrence as TaskRecurrence);
    if (next) {
      const series = t.seriesId ?? t.id;
      if (!t.seriesId) await db.update(s.tasks).set({ seriesId: series }).where(eq(s.tasks.id, t.id));
      await db.insert(s.tasks).values({
        title: t.title, description: t.description, assigneeId: t.assigneeId, pendingOwnerEmail: t.pendingOwnerEmail, createdBy: t.createdBy, priority: t.priority, status: "a_faire",
        dueDate: next, contactId: t.contactId, episodeId: t.episodeId, kind: t.kind, recurrence: t.recurrence, seriesId: series, automationKey: `rec:${series}:${next}`,
      }).onConflictDoNothing();
    }
  }
}

export async function setTaskStatus(id: string, status: "a_faire" | "en_cours" | "en_attente" | "termine") {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const [before] = await db.select().from(s.tasks).where(eq(s.tasks.id, id));
    if (!before) userError("Tâche introuvable");
    const [t] = await db.update(s.tasks).set({ status, completedAt: status === "termine" ? new Date() : null, updatedAt: new Date() }).where(eq(s.tasks.id, id)).returning();
    await audit({ userId: u.id, action: "tache.statut", entityType: "task", entityId: id, summary: `« ${t.title} » → ${status}` });
    if (status === "termine" && before.status !== "termine") await notifyDone(t, u);
    else if (t.parentId) await syncProject(t.parentId);
    return { ok: true as const };
  });
}

/** Projet commun (ex. « Créer les comptes Apple Podcasts ») : une tâche partagée qui regroupe des étapes. */
export async function createProject(input: { title: string; description?: string; dueDate?: string }) {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const title = z.string().trim().min(1, "Le titre est obligatoire").max(300).parse(input.title);
    const [t] = await db.insert(s.tasks).values({ title, description: input.description?.trim() || null, assigneeId: null, createdBy: u.id, isProject: true, dueDate: input.dueDate || null }).returning();
    await audit({ userId: u.id, action: "projet.creation", entityType: "task", entityId: t.id, summary: `Projet commun « ${t.title} » créé` });
    return { ok: true as const, data: t.id, message: "Projet créé" };
  });
}

export async function addProjectStep(projectId: string, input: { title: string; assigneeId?: string; dueDate?: string }) {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const title = z.string().trim().min(1, "Le titre de l'étape est obligatoire").max(300).parse(input.title);
    const [p] = await db.select().from(s.tasks).where(and(eq(s.tasks.id, projectId), eq(s.tasks.isProject, true)));
    if (!p) userError("Projet introuvable");
    const assignee = input.assigneeId ? z.uuid().parse(input.assigneeId) : null;
    const [t] = await db.insert(s.tasks).values({ title, assigneeId: assignee, createdBy: u.id, parentId: projectId, dueDate: input.dueDate || null }).returning();
    if (t.assigneeId && t.assigneeId !== u.id) await notify({ userIds: [t.assigneeId], type: "tache_attribuee", title: `${u.name} vous a confié une étape : ${t.title}`, body: `Projet « ${p.title} »`, link: `/missions?espace=communes`, actorId: u.id });
    await syncProject(projectId);
    return { ok: true as const, data: t.id, message: "Étape ajoutée" };
  });
}

export async function deleteTask(id: string) {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const [t] = await db.select().from(s.tasks).where(eq(s.tasks.id, id));
    if (!t) userError("Tâche introuvable");
    if (t.createdBy !== u.id && !can(u, "taches.supprimer_toutes")) userError("Vous ne pouvez supprimer que les tâches que vous avez créées.");
    await db.delete(s.attachments).where(and(eq(s.attachments.entityType, "task"), eq(s.attachments.entityId, id)));
    await db.delete(s.tasks).where(eq(s.tasks.id, id));
    await audit({ userId: u.id, action: "tache.suppression", entityType: "task", entityId: id, summary: `Tâche « ${t.title} » supprimée`, metadata: { title: t.title, assigneeId: t.assigneeId, dueDate: t.dueDate } });
    return { ok: true as const, message: "Tâche supprimée" };
  });
}

export async function addTaskComment(taskId: string, body: string) {
  return run(async () => {
    const u = await assertPermission("taches.voir");
    const text = z.string().trim().min(1, "Commentaire vide").max(5000).parse(body);
    const [t] = await db.select().from(s.tasks).where(eq(s.tasks.id, taskId));
    if (!t) userError("Tâche introuvable");
    await db.insert(s.taskComments).values({ taskId, userId: u.id, body: text });
    await notify({ userIds: [t.assigneeId, t.createdBy], type: "commentaire", title: `${u.name} a commenté « ${t.title} »`, body: text.slice(0, 140), link: `/missions?tache=${t.id}`, actorId: u.id });
    return { ok: true as const };
  });
}
