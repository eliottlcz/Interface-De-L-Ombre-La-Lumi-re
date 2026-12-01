"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/lib/db";
import { assertPermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { run, userError } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";

const blank = (v: unknown) => (v === "" ? null : v);
const IdeaInput = z.object({
  title: z.string().trim().min(1, "Le titre est obligatoire").max(300),
  description: z.preprocess(blank, z.string().trim().max(5000).nullable().optional()),
  category: z.preprocess(blank, z.string().trim().max(60).nullable().optional()),
});
export type IdeaInputT = z.input<typeof IdeaInput>;

/** Idées 100 % manuelles : tout membre de l'équipe peut en ajouter ; l'auteur (ou un administrateur) peut les modifier ou les supprimer. */
export async function saveIdea(id: string | null, input: IdeaInputT) {
  return run(async () => {
    const u = await assertPermission("idees.voir");
    const v = IdeaInput.parse(input);
    if (id) {
      const [before] = await db.select().from(s.teamIdeas).where(eq(s.teamIdeas.id, id));
      if (!before) userError("Idée introuvable");
      if (before.authorId !== u.id && !can(u, "utilisateurs.gerer")) userError("Seul l'auteur de l'idée peut la modifier.");
      await db.update(s.teamIdeas).set({ title: v.title, description: v.description ?? null, category: v.category ?? null, updatedAt: new Date() }).where(eq(s.teamIdeas.id, id));
    } else {
      const [i] = await db.insert(s.teamIdeas).values({ title: v.title, description: v.description ?? null, category: v.category ?? null, authorId: u.id }).returning({ id: s.teamIdeas.id });
      id = i.id;
      const others = (await db.select({ id: s.users.id }).from(s.users)).map((x) => x.id).filter((x) => x !== u.id);
      if (others.length) await notify({ userIds: others, type: "tache_attribuee", title: `${u.name} a ajouté une idée`, body: v.title, link: `/idees?idee=${id}`, actorId: u.id });
    }
    await audit({ userId: u.id, action: id ? "idee.enregistrement" : "idee.creation", entityType: "idea", entityId: id ?? undefined, summary: `Idée : ${v.title}` });
    return { ok: true as const, message: "Idée enregistrée" };
  });
}

export async function deleteIdea(id: string) {
  return run(async () => {
    const u = await assertPermission("idees.voir");
    const [before] = await db.select().from(s.teamIdeas).where(eq(s.teamIdeas.id, id));
    if (!before) userError("Idée introuvable");
    if (before.authorId !== u.id && !can(u, "utilisateurs.gerer")) userError("Seul l'auteur de l'idée peut la supprimer.");
    await db.delete(s.teamIdeas).where(eq(s.teamIdeas.id, id));
    await audit({ userId: u.id, action: "idee.suppression", entityType: "idea", entityId: id, summary: `Idée supprimée : ${before.title}` });
    return { ok: true as const, message: "Idée supprimée" };
  });
}

export async function ideaToTask(id: string, assigneeId: string | null, dueDate: string | null) {
  return run(async () => {
    const u = await assertPermission("taches.modifier");
    const [i] = await db.select().from(s.teamIdeas).where(eq(s.teamIdeas.id, id));
    if (!i) userError("Idée introuvable");
    const [t] = await db.insert(s.tasks).values({ title: i.title.slice(0, 300), description: i.description, assigneeId: assigneeId || null, dueDate: dueDate || null, createdBy: u.id, priority: "normale" }).returning();
    if (t.assigneeId && t.assigneeId !== u.id) await notify({ userIds: [t.assigneeId], type: "tache_attribuee", title: `${u.name} vous a confié une idée à creuser`, body: t.title, link: `/missions?tache=${t.id}`, actorId: u.id });
    await audit({ userId: u.id, action: "idee.tache", entityType: "task", entityId: t.id, summary: `Idée transformée en tâche : ${i.title}` });
    return { ok: true as const, message: "Tâche créée à partir de l'idée" };
  });
}
